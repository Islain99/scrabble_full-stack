# app/audit/service.py
#
# Journal d'audit : enregistrement « au mieux » des actions des joueurs et du système.
#
#   record(db, "account.login", actor=user)       → ligne écrite APRÈS la validation
#                                                    de la transaction de la requête
#   record(..., keep_on_error=True)                → écrite même si la requête échoue
#                                                    (tentative refusée, signature invalide…)
#   await write("security.rate_limited", ...)      → hors requête (boucles de fond, limiteur)
#
# Les lignes sont écrites dans une session à part, après la requête : un journal
# indisponible ne fait jamais échouer l'action du joueur, et une action annulée
# (rollback) ne laisse pas de trace trompeuse.
#
# Adresse IP et navigateur viennent du middleware AuditContextMiddleware (contextvars).
from __future__ import annotations

import asyncio
import logging
import time
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit.models import AuditEvent
from app.core.config import get_settings
from app.db import database as db

logger = logging.getLogger(__name__)

CATEGORIES = ("account", "security", "billing", "game", "support", "chat")
CLEANUP_INTERVAL_S = 6 * 60 * 60
_PENDING = "audit_pending"

_ip: ContextVar[Optional[str]] = ContextVar("audit_ip", default=None)
_ua: ContextVar[Optional[str]] = ContextVar("audit_ua", default=None)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ── Contexte de la requête (IP, navigateur) ───────────────────────

def client_ip_from_headers(headers: dict[str, str], fallback: Optional[str]) -> Optional[str]:
    forwarded = headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45] or None
    return (fallback or "")[:45] or None


class AuditContextMiddleware:
    """Middleware ASGI : retient l'IP et le navigateur de la requête pour le journal."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers") or []}
        client = scope.get("client")
        t_ip = _ip.set(client_ip_from_headers(headers, client[0] if client else None))
        t_ua = _ua.set((headers.get("user-agent") or "")[:200] or None)
        try:
            await self.app(scope, receive, send)
        finally:
            _ip.reset(t_ip)
            _ua.reset(t_ua)


# ── Enregistrement ────────────────────────────────────────────────

def _event(action: str, actor_id: Optional[int], target_type: Optional[str], target_id: Optional[int],
           details: Optional[dict[str, Any]], with_ip: bool = True) -> AuditEvent:
    category = action.split(".", 1)[0]
    if category not in CATEGORIES:
        raise ValueError(f"Catégorie d'audit inconnue : {action}")
    return AuditEvent(
        actor_id=actor_id, category=category, action=action[:48],
        target_type=target_type, target_id=target_id,
        details={k: v for k, v in (details or {}).items() if v is not None} or None,
        ip=_ip.get() if with_ip else None, user_agent=_ua.get() if with_ip else None, created_at=_utcnow(),
    )


def record(session: AsyncSession, action: str, *, actor=None, actor_id: Optional[int] = None,
           target_type: Optional[str] = None, target_id: Optional[int] = None,
           details: Optional[dict[str, Any]] = None, keep_on_error: bool = False,
           with_ip: bool = True) -> None:
    """Met une ligne en attente ; get_db l'écrit après la requête (jamais d'exception)."""
    try:
        if actor is not None:
            actor_id = actor.id
        event = _event(action, actor_id, target_type, target_id, details, with_ip)
        session.info.setdefault(_PENDING, []).append((event, keep_on_error))
    except Exception as exc:                       # le journal ne bloque jamais l'action
        logger.warning("Audit %s ignoré : %s", action, exc)


async def _insert(events: list[AuditEvent]) -> None:
    if not events or db.AsyncSessionLocal is None:
        return
    try:
        async with db.AsyncSessionLocal() as session:
            session.add_all(events)
            await session.commit()
    except Exception as exc:
        logger.warning("Journal d'audit : %d ligne(s) non écrite(s) : %s", len(events), exc)


async def flush_pending(session: AsyncSession, committed: bool) -> None:
    """Appelé par get_db à la fin de la requête."""
    pending = session.info.pop(_PENDING, None)
    if not pending:
        return
    await _insert([e for e, keep in pending if committed or keep])


async def write(action: str, *, actor_id: Optional[int] = None, target_type: Optional[str] = None,
                target_id: Optional[int] = None, details: Optional[dict[str, Any]] = None) -> None:
    """Écriture immédiate, hors transaction de requête."""
    try:
        event = _event(action, actor_id, target_type, target_id, details)
    except Exception as exc:
        logger.warning("Audit %s ignoré : %s", action, exc)
        return
    await _insert([event])


def write_soon(action: str, **kwargs) -> None:
    """write() sans attendre (appelé depuis du code synchrone ou un chemin critique)."""
    try:
        asyncio.get_running_loop().create_task(write(action, **kwargs))
    except RuntimeError:
        pass


class Throttle:
    """N'enregistre un même événement qu'une fois par fenêtre (par clé), en mémoire."""

    def __init__(self, seconds: int, max_keys: int = 10_000):
        self.seconds, self.max_keys = seconds, max_keys
        self._seen: dict[str, float] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        last = self._seen.get(key)
        if last is not None and now - last < self.seconds:
            return False
        if len(self._seen) >= self.max_keys:
            self._seen = {k: t for k, t in self._seen.items() if now - t < self.seconds}
        self._seen[key] = now
        return True

    def clear(self) -> None:
        self._seen.clear()


# ── Vie privée et rétention ───────────────────────────────────────

async def forget_user(session: AsyncSession, user_id: int) -> None:
    """Suppression de compte : IP et navigateur des lignes du joueur effacés (même transaction)."""
    try:
        async with session.begin_nested():
            await session.execute(update(AuditEvent).where(AuditEvent.actor_id == user_id)
                                  .values(ip=None, user_agent=None))
    except Exception as exc:
        logger.warning("Audit : anonymisation du joueur %d impossible : %s", user_id, exc)


async def cleanup(now: Optional[datetime] = None) -> int:
    if db.AsyncSessionLocal is None:
        return 0
    days = max(1, get_settings().AUDIT_RETENTION_DAYS)
    cutoff = (now or _utcnow()) - timedelta(days=days)
    async with db.AsyncSessionLocal() as session:
        async with session.begin():
            result = await session.execute(delete(AuditEvent).where(AuditEvent.created_at < cutoff))
    count = result.rowcount or 0
    if count:
        logger.info("Journal d'audit : %d ligne(s) de plus de %d jours effacée(s)", count, days)
    return count


async def run_cleanup_loop() -> None:
    while True:
        try:
            await cleanup()
        except Exception as exc:
            logger.warning("Nettoyage du journal d'audit en échec : %s", exc)
        await asyncio.sleep(CLEANUP_INTERVAL_S)
