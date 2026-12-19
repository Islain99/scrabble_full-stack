# app/audit/models.py
#
# Journal d'audit : ce que font les joueurs et le système dans l'application
# (inscription, connexion, paiement, suppression de compte, signalement…).
# Les actions des administrateurs restent dans admin_actions (app/admin/models.py).
# Les lignes sont effacées après AUDIT_RETENTION_DAYS jours (app/audit/service.py).
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base

JSONType = JSON().with_variant(JSONB(), "postgresql")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (
        Index("ix_audit_events_target", "target_type", "target_id"),
        Index("ix_audit_events_category_id", "category", "id"),
    )

    id:          Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # Joueur à l'origine de l'action ; NULL = système, invité ou compte supprimé
    actor_id:    Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    category:    Mapped[str] = mapped_column(String(16), nullable=False)        # account, security, billing…
    action:      Mapped[str] = mapped_column(String(48), nullable=False)        # ex. account.login
    target_type: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    target_id:   Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    details:     Mapped[Optional[dict]] = mapped_column(JSONType, nullable=True)
    ip:          Mapped[Optional[str]] = mapped_column(String(45), nullable=True)
    user_agent:  Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    created_at:  Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False, index=True)
