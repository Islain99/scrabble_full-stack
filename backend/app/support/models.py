# app/support/models.py
#
# Support technique : une demande (ticket) par problème, suivie d'un fil de
# messages entre le joueur et l'équipe. Un invité (non connecté) peut écrire :
# il laisse son adresse et reçoit les réponses par courriel.
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TicketStatus:
    OPEN     = "open"        # en attente d'une réponse de l'équipe
    ANSWERED = "answered"    # l'équipe a répondu, la balle est chez le joueur
    CLOSED   = "closed"      # résolue


TICKET_STATUSES = (TicketStatus.OPEN, TicketStatus.ANSWERED, TicketStatus.CLOSED)
TICKET_CATEGORIES = ("account", "payment", "bug", "game", "suggestion", "other")


class SupportTicket(Base):
    __tablename__ = "support_tickets"
    __table_args__ = (
        Index("ix_support_tickets_status_last", "status", "last_message_at"),
    )

    id:          Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # None pour un invité. Supprimer son compte supprime aussi ses demandes (CASCADE).
    user_id:     Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                                                       nullable=True, index=True)
    name:        Mapped[str] = mapped_column(String(64), nullable=False, default="")
    email:       Mapped[str] = mapped_column(String(255), nullable=False)
    category:    Mapped[str] = mapped_column(String(16), nullable=False, default="other")
    subject:     Mapped[str] = mapped_column(String(120), nullable=False)
    status:      Mapped[str] = mapped_column(String(12), nullable=False, default=TicketStatus.OPEN)
    lang:        Mapped[str] = mapped_column(String(2), nullable=False, default="fr")
    user_agent:  Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    # Non-lus : un nouveau message du joueur pour l'équipe, une réponse de l'équipe pour le joueur
    admin_unread: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    user_unread:  Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at:  Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    last_message_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    closed_at:   Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class SupportMessage(Base):
    __tablename__ = "support_messages"

    id:         Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ticket_id:  Mapped[int] = mapped_column(Integer, ForeignKey("support_tickets.id", ondelete="CASCADE"),
                                            nullable=False, index=True)
    author_id:  Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    from_staff: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    body:       Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
