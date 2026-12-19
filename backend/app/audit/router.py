# app/audit/router.py
#
# Dashboard administrateur : journal d'audit (actions des joueurs et du système).
#   GET /admin/audit   ?category=&user_id=&action=&before_id=&limit=
#   GET /admin/audit/summary   nombre de lignes des dernières 24 h, par catégorie
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.deps import require_admin
from app.audit.models import AuditEvent
from app.audit.service import CATEGORIES
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import User

router = APIRouter(prefix="/admin/audit", tags=["Administration"])


class AuditOut(BaseModel):
    id: int
    category: str
    action: str
    actor_id: Optional[int]
    actor_name: Optional[str]
    target_type: Optional[str]
    target_id: Optional[int]
    target_name: Optional[str]
    details: Optional[dict]
    ip: Optional[str]
    user_agent: Optional[str]
    created_at: datetime


class AuditSummary(BaseModel):
    retention_days: int
    last_24h: dict[str, int]


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def audit_rows(db: AsyncSession, *, limit: int = 50, before_id: Optional[int] = None,
                     category: Optional[str] = None, user_id: Optional[int] = None,
                     action: Optional[str] = None) -> list[AuditOut]:
    conditions = []
    if before_id:
        conditions.append(AuditEvent.id < before_id)
    if category:
        conditions.append(AuditEvent.category == category)
    if action:
        conditions.append(AuditEvent.action == action)
    if user_id:
        conditions.append(or_(AuditEvent.actor_id == user_id,
                              (AuditEvent.target_type == "user") & (AuditEvent.target_id == user_id)))
    rows = (await db.execute(
        select(AuditEvent).where(*conditions).order_by(AuditEvent.id.desc()).limit(limit)
    )).scalars().all()
    ids = {r.actor_id for r in rows if r.actor_id} | {r.target_id for r in rows if r.target_type == "user" and r.target_id}
    names = dict((await db.execute(select(User.id, User.display_name).where(User.id.in_(ids)))).all()) if ids else {}
    return [AuditOut(
        id=r.id, category=r.category, action=r.action, actor_id=r.actor_id, actor_name=names.get(r.actor_id),
        target_type=r.target_type, target_id=r.target_id,
        target_name=names.get(r.target_id) if r.target_type == "user" else None,
        details=r.details, ip=r.ip, user_agent=r.user_agent, created_at=_as_utc(r.created_at),
    ) for r in rows]


@router.get("", response_model=list[AuditOut], summary="Journal d'audit (joueurs et système)")
async def list_audit(limit: int = Query(50, ge=1, le=200), before_id: Optional[int] = Query(None, ge=1),
                     category: Optional[str] = Query(None, pattern="^(" + "|".join(CATEGORIES) + ")$"),
                     user_id: Optional[int] = Query(None, ge=1),
                     action: Optional[str] = Query(None, max_length=48),
                     _admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return await audit_rows(db, limit=limit, before_id=before_id, category=category, user_id=user_id, action=action)


@router.get("/summary", response_model=AuditSummary, summary="Activité des dernières 24 h")
async def audit_summary(_admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    counts = dict((await db.execute(
        select(AuditEvent.category, func.count(AuditEvent.id))
        .where(AuditEvent.created_at >= since).group_by(AuditEvent.category)
    )).all())
    return AuditSummary(retention_days=max(1, get_settings().AUDIT_RETENTION_DAYS),
                        last_24h={c: counts.get(c, 0) for c in CATEGORIES})
