# app/support/router.py
#
# Support technique.
#
# Joueur (connecté ou invité) :
#   POST   /support/tickets                 nouvelle demande (un invité donne son adresse)
#   GET    /support/tickets                 mes demandes (connecté)
#   GET    /support/tickets/{id}            fil d'une demande (la marque comme lue)
#   POST   /support/tickets/{id}/messages   répondre à l'équipe (rouvre la demande)
#   POST   /support/tickets/{id}/close      marquer comme résolue
#
# Administrateur (dashboard, #/admin/support) :
#   GET    /admin/support                   demandes (filtre, recherche, pages) + compteurs
#   GET    /admin/support/summary           compteurs seuls (pastille du menu)
#   GET    /admin/support/{id}              fil complet (marque comme lu par l'équipe)
#   POST   /admin/support/{id}/reply        répondre : cloche + push + courriel au joueur
#   PATCH  /admin/support/{id}              changer le statut (ouverte / résolue)
#
# Chaque nouvelle demande et chaque relance du joueur part aussi par courriel à
# la boîte du support (voir app/core/mailer.py et app/support/service.py).
from __future__ import annotations

import re
import time
from collections import defaultdict
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from pydantic import BaseModel, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.deps import log_action, require_admin
from app.auth.dependencies import get_current_user, get_current_user_optional
from app.core import mailer
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import User
from app.support import service
from app.support.models import (
    TICKET_CATEGORIES, SupportMessage, SupportTicket, TicketStatus,
)

router = APIRouter(prefix="/support", tags=["Support technique"])
admin_router = APIRouter(prefix="/admin/support", tags=["Admin — support technique"])

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")
MAX_OPEN_PER_USER = 5


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ── Anti-abus : fenêtre glissante en mémoire (comme /auth) ─────────

class _Limiter:
    def __init__(self, max_calls: int, window_s: int):
        self.max_calls, self.window_s = max_calls, window_s
        self._hits: dict[str, list[float]] = defaultdict(list)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        hits = [t for t in self._hits[key] if t > now - self.window_s]
        if len(hits) >= self.max_calls:
            self._hits[key] = hits
            return False
        hits.append(now)
        self._hits[key] = hits
        if len(self._hits) > 5000:
            for k in [k for k, v in self._hits.items() if not v or v[-1] < now - self.window_s]:
                self._hits.pop(k, None)
        return True


_new_ticket_limiter = _Limiter(max_calls=5, window_s=3600)     # 5 demandes par heure et par IP / compte
_message_limiter = _Limiter(max_calls=20, window_s=600)        # 20 messages par 10 min


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _too_many():
    return HTTPException(status_code=429, detail="Trop de demandes. Réessayez un peu plus tard.",
                         headers={"Retry-After": "600"})


# ── Schémas ───────────────────────────────────────────────────────

def _clean_body(v: str) -> str:
    v = (v or "").strip()
    if not 10 <= len(v) <= 5000:
        raise ValueError("Le message fait de 10 à 5000 caractères.")
    return v


class TicketIn(BaseModel):
    category: str = "other"
    subject: str
    message: str
    email: Optional[str] = None          # obligatoire pour un invité
    name: Optional[str] = None
    lang: str = "fr"

    @field_validator("category")
    @classmethod
    def _category(cls, v):
        if v not in TICKET_CATEGORIES:
            raise ValueError("Catégorie inconnue.")
        return v

    @field_validator("subject")
    @classmethod
    def _subject(cls, v):
        v = " ".join((v or "").split())
        if not 3 <= len(v) <= 120:
            raise ValueError("Le sujet fait de 3 à 120 caractères.")
        return v

    @field_validator("message")
    @classmethod
    def _message(cls, v):
        return _clean_body(v)

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        if v is None or not v.strip():
            return None
        v = v.strip()
        if not EMAIL_RE.match(v):
            raise ValueError("Adresse courriel invalide.")
        return v

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        return " ".join(v.split())[:64] if v else None

    @field_validator("lang")
    @classmethod
    def _lang(cls, v):
        return v if v in ("fr", "en") else "fr"


class MessageIn(BaseModel):
    body: str

    @field_validator("body")
    @classmethod
    def _body(cls, v):
        return _clean_body(v)


class ReplyIn(MessageIn):
    close: bool = False


class StatusIn(BaseModel):
    status: Literal["open", "closed"]


class MessageOut(BaseModel):
    id: int
    from_staff: bool
    author_name: Optional[str]
    body: str
    created_at: datetime


class TicketOut(BaseModel):
    id: int
    category: str
    subject: str
    status: str
    unread: bool
    created_at: datetime
    last_message_at: datetime
    closed_at: Optional[datetime]


class TicketDetail(TicketOut):
    messages: list[MessageOut]


class TicketCreated(BaseModel):
    id: int
    status: str
    email_sent: bool                     # la boîte du support a été prévenue par courriel
    has_account: bool


class AdminTicketRow(BaseModel):
    id: int
    category: str
    subject: str
    status: str
    unread: bool
    name: str
    email: str
    user_id: Optional[int]
    user_name: Optional[str]
    lang: str
    messages: int
    created_at: datetime
    last_message_at: datetime


class AdminTicketDetail(AdminTicketRow):
    user_agent: Optional[str]
    closed_at: Optional[datetime]
    thread: list[MessageOut]


class SupportCounts(BaseModel):
    open: int
    answered: int
    closed: int
    unread: int


class AdminTicketsPage(BaseModel):
    items: list[AdminTicketRow]
    total: int
    page: int
    page_size: int
    counts: SupportCounts
    mail_transport: Optional[str]        # resend | smtp | None
    support_emails: list[str]


class ReplyResult(BaseModel):
    ticket: AdminTicketDetail
    email_sent: bool


# ── Aides ─────────────────────────────────────────────────────────

async def _messages(db: AsyncSession, ticket_id: int) -> list[MessageOut]:
    rows = (await db.execute(
        select(SupportMessage, User.display_name)
        .outerjoin(User, User.id == SupportMessage.author_id)
        .where(SupportMessage.ticket_id == ticket_id)
        .order_by(SupportMessage.id)
    )).all()
    return [MessageOut(id=m.id, from_staff=m.from_staff, body=m.body, created_at=_as_utc(m.created_at),
                       # Côté joueur, l'équipe signe « Verbatile » ; le nom est ajouté par l'admin
                       author_name=name) for m, name in rows]


def _ticket_out(t: SupportTicket, *, unread: bool) -> dict:
    return dict(id=t.id, category=t.category, subject=t.subject, status=t.status, unread=unread,
                created_at=_as_utc(t.created_at), last_message_at=_as_utc(t.last_message_at))


async def _my_ticket(db: AsyncSession, ticket_id: int, user: User) -> SupportTicket:
    ticket = await db.get(SupportTicket, ticket_id)
    if ticket is None or ticket.user_id != user.id:
        raise HTTPException(status_code=404, detail="Demande introuvable.")
    return ticket


async def _player_detail(db: AsyncSession, ticket: SupportTicket) -> TicketDetail:
    msgs = await _messages(db, ticket.id)
    for m in msgs:                        # les joueurs ne voient pas le nom des administrateurs
        m.author_name = "Verbatile" if m.from_staff else None
    return TicketDetail(**_ticket_out(ticket, unread=ticket.user_unread),
                        closed_at=_as_utc(ticket.closed_at), messages=msgs)


# ── Joueur ────────────────────────────────────────────────────────

@router.post("/tickets", response_model=TicketCreated, status_code=201, summary="Contacter le support")
async def create_ticket(body: TicketIn, request: Request, background: BackgroundTasks,
                        user: Optional[User] = Depends(get_current_user_optional),
                        db: AsyncSession = Depends(get_db)):
    if not _new_ticket_limiter.allow(f"u{user.id}" if user else f"ip{_client_ip(request)}"):
        raise _too_many()
    if user is None and not body.email:
        raise HTTPException(status_code=422, detail="Indiquez votre adresse courriel pour recevoir la réponse.")
    if user is not None:
        open_count = (await db.execute(
            select(func.count(SupportTicket.id))
            .where(SupportTicket.user_id == user.id, SupportTicket.status != TicketStatus.CLOSED)
        )).scalar_one()
        if open_count >= MAX_OPEN_PER_USER:
            raise HTTPException(status_code=429, detail="Vous avez déjà plusieurs demandes en cours : "
                                                        "complétez-les plutôt que d'en ouvrir une nouvelle.")
    now = _utcnow()
    ticket = SupportTicket(
        user_id=user.id if user else None,
        name=(body.name or (user.display_name if user else "") or "")[:64],
        email=body.email or (user.email if user else ""),
        category=body.category, subject=body.subject, lang=body.lang, status=TicketStatus.OPEN,
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
        admin_unread=True, user_unread=False, created_at=now, last_message_at=now,
    )
    db.add(ticket)
    await db.flush()
    db.add(SupportMessage(ticket_id=ticket.id, author_id=user.id if user else None,
                          from_staff=False, body=body.message, created_at=now))
    await db.flush()
    from app.audit import service as audit
    audit.record(db, "support.ticket", actor=user, target_type="ticket", target_id=ticket.id,
                 details={"category": ticket.category, "guest": user is None or None})
    # Courriels après la réponse : la requête du joueur n'attend pas le serveur de courriel
    snapshot = SupportTicket(id=ticket.id, name=ticket.name, email=ticket.email, category=ticket.category,
                             subject=ticket.subject, lang=ticket.lang, user_agent=ticket.user_agent)
    background.add_task(service.mail_staff_new_message, snapshot, body.message, first=True,
                        account=f"{user.display_name} (#{user.id})" if user else None)
    if user is None:
        background.add_task(service.mail_player_received, snapshot)
    return TicketCreated(id=ticket.id, status=ticket.status,
                         email_sent=mailer.enabled() and bool(get_settings().support_emails),
                         has_account=user is not None)


@router.get("/tickets", response_model=list[TicketOut], summary="Mes demandes")
async def my_tickets(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(SupportTicket).where(SupportTicket.user_id == user.id)
        .order_by(SupportTicket.last_message_at.desc()).limit(50)
    )).scalars().all()
    return [TicketOut(**_ticket_out(t, unread=t.user_unread), closed_at=_as_utc(t.closed_at)) for t in rows]


@router.get("/tickets/{ticket_id}", response_model=TicketDetail, summary="Fil d'une demande")
async def my_ticket(ticket_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    ticket = await _my_ticket(db, ticket_id, user)
    detail = await _player_detail(db, ticket)
    if ticket.user_unread:
        ticket.user_unread = False
        await db.flush()
        await service.clear_player_notification(user.firebase_uid, ticket.id)
    return detail


@router.post("/tickets/{ticket_id}/messages", response_model=TicketDetail, summary="Répondre à l'équipe")
async def add_message(ticket_id: int, body: MessageIn, background: BackgroundTasks,
                      user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if not _message_limiter.allow(f"u{user.id}"):
        raise _too_many()
    ticket = await _my_ticket(db, ticket_id, user)
    now = _utcnow()
    db.add(SupportMessage(ticket_id=ticket.id, author_id=user.id, from_staff=False, body=body.body, created_at=now))
    ticket.status = TicketStatus.OPEN       # rouvre une demande résolue
    ticket.closed_at = None
    ticket.admin_unread = True
    ticket.user_unread = False
    ticket.last_message_at = now
    await db.flush()
    snapshot = SupportTicket(id=ticket.id, name=ticket.name, email=ticket.email, category=ticket.category,
                             subject=ticket.subject, lang=ticket.lang, user_agent=ticket.user_agent)
    background.add_task(service.mail_staff_new_message, snapshot, body.body, first=False,
                        account=f"{user.display_name} (#{user.id})")
    return await _player_detail(db, ticket)


@router.post("/tickets/{ticket_id}/close", response_model=TicketDetail, summary="Marquer comme résolue")
async def close_my_ticket(ticket_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    ticket = await _my_ticket(db, ticket_id, user)
    if ticket.status != TicketStatus.CLOSED:
        ticket.status = TicketStatus.CLOSED
        ticket.closed_at = _utcnow()
        ticket.user_unread = False
        await db.flush()
    return await _player_detail(db, ticket)


# ── Administrateur ────────────────────────────────────────────────

async def _counts(db: AsyncSession) -> SupportCounts:
    by_status = dict((await db.execute(
        select(SupportTicket.status, func.count(SupportTicket.id)).group_by(SupportTicket.status)
    )).all())
    unread = (await db.execute(
        select(func.count(SupportTicket.id)).where(SupportTicket.admin_unread == True)  # noqa: E712
    )).scalar_one()
    return SupportCounts(open=by_status.get("open", 0), answered=by_status.get("answered", 0),
                         closed=by_status.get("closed", 0), unread=unread)


async def _admin_rows(db: AsyncSession, tickets: list[SupportTicket]) -> list[AdminTicketRow]:
    ids = [t.id for t in tickets]
    counts = dict((await db.execute(
        select(SupportMessage.ticket_id, func.count(SupportMessage.id))
        .where(SupportMessage.ticket_id.in_(ids)).group_by(SupportMessage.ticket_id)
    )).all()) if ids else {}
    user_ids = {t.user_id for t in tickets if t.user_id}
    names = dict((await db.execute(
        select(User.id, User.display_name).where(User.id.in_(user_ids))
    )).all()) if user_ids else {}
    return [AdminTicketRow(
        id=t.id, category=t.category, subject=t.subject, status=t.status, unread=t.admin_unread,
        name=t.name or "", email=t.email, user_id=t.user_id, user_name=names.get(t.user_id), lang=t.lang,
        messages=counts.get(t.id, 0), created_at=_as_utc(t.created_at), last_message_at=_as_utc(t.last_message_at),
    ) for t in tickets]


async def _admin_detail(db: AsyncSession, ticket: SupportTicket) -> AdminTicketDetail:
    row = (await _admin_rows(db, [ticket]))[0]
    return AdminTicketDetail(**row.model_dump(), user_agent=ticket.user_agent,
                             closed_at=_as_utc(ticket.closed_at), thread=await _messages(db, ticket.id))


async def _ticket_or_404(db: AsyncSession, ticket_id: int) -> SupportTicket:
    ticket = await db.get(SupportTicket, ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Demande introuvable.")
    return ticket


@admin_router.get("", response_model=AdminTicketsPage, summary="Demandes de support")
async def admin_tickets(
    status: Optional[Literal["open", "answered", "closed", "unread"]] = None,
    q: str = Query("", max_length=64, description="Sujet, nom, courriel ou n° de demande"),
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
    _admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    where = []
    if status == "unread":
        where.append(SupportTicket.admin_unread == True)  # noqa: E712
    elif status:
        where.append(SupportTicket.status == status)
    term = q.strip()
    if term:
        like = f"%{term.lower()}%"
        cond = [func.lower(SupportTicket.subject).like(like), func.lower(SupportTicket.name).like(like),
                func.lower(SupportTicket.email).like(like)]
        if term.lstrip("#").isdigit():
            cond.append(SupportTicket.id == int(term.lstrip("#")))
        where.append(or_(*cond))
    total = (await db.execute(select(func.count(SupportTicket.id)).where(*where))).scalar_one()
    rows = (await db.execute(
        select(SupportTicket).where(*where)
        # Non-lues d'abord, puis les plus récentes
        .order_by(SupportTicket.admin_unread.desc(), SupportTicket.last_message_at.desc())
        .offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    return AdminTicketsPage(items=await _admin_rows(db, list(rows)), total=total, page=page, page_size=page_size,
                            counts=await _counts(db), mail_transport=mailer.transport(),
                            support_emails=get_settings().support_emails)


@admin_router.get("/summary", response_model=SupportCounts, summary="Compteurs du support")
async def admin_summary(_admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return await _counts(db)


@admin_router.get("/{ticket_id}", response_model=AdminTicketDetail, summary="Fil d'une demande (admin)")
async def admin_ticket(ticket_id: int, _admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    ticket = await _ticket_or_404(db, ticket_id)
    if ticket.admin_unread:
        ticket.admin_unread = False
        await db.flush()
    return await _admin_detail(db, ticket)


@admin_router.post("/{ticket_id}/reply", response_model=ReplyResult, summary="Répondre au joueur")
async def admin_reply(ticket_id: int, body: ReplyIn, admin: User = Depends(require_admin),
                      db: AsyncSession = Depends(get_db)):
    ticket = await _ticket_or_404(db, ticket_id)
    now = _utcnow()
    db.add(SupportMessage(ticket_id=ticket.id, author_id=admin.id, from_staff=True, body=body.body, created_at=now))
    ticket.status = TicketStatus.CLOSED if body.close else TicketStatus.ANSWERED
    ticket.closed_at = now if body.close else None
    ticket.admin_unread = False
    ticket.user_unread = ticket.user_id is not None
    ticket.last_message_at = now
    log_action(db, admin, "support.reply", target_type="support", target_id=ticket.id,
               details={"subject": ticket.subject, "closed": body.close})
    await db.flush()
    player = await db.get(User, ticket.user_id) if ticket.user_id else None
    await service.notify_player_reply(player.firebase_uid if player else None, ticket)
    # Envoyé ici (et non en tâche de fond) pour dire à l'admin si le courriel est parti
    sent = await service.mail_player_reply(ticket, body.body, closed=body.close, has_account=player is not None)
    return ReplyResult(ticket=await _admin_detail(db, ticket), email_sent=sent)


@admin_router.patch("/{ticket_id}", response_model=AdminTicketDetail, summary="Changer le statut d'une demande")
async def admin_set_status(ticket_id: int, body: StatusIn, admin: User = Depends(require_admin),
                           db: AsyncSession = Depends(get_db)):
    ticket = await _ticket_or_404(db, ticket_id)
    if ticket.status != body.status:
        ticket.status = body.status
        ticket.closed_at = _utcnow() if body.status == TicketStatus.CLOSED else None
        log_action(db, admin, "support.status", target_type="support", target_id=ticket.id,
                   details={"subject": ticket.subject, "status": body.status})
        await db.flush()
    return await _admin_detail(db, ticket)
