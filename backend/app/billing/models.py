# app/billing/models.py
#
# Paiements Stripe :
#   credit_packs     packs de crédits vendus (prix défini dans Stripe)
#   purchases        achats payés (pack, abonnement) : historique du joueur et de l'admin
#   stripe_events    événements Stripe déjà traités (un webhook peut arriver deux fois)
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CreditPack(Base):
    __tablename__ = "credit_packs"

    id:              Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug:            Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    name_fr:         Mapped[str] = mapped_column(String(40), nullable=False)
    name_en:         Mapped[str] = mapped_column(String(40), nullable=False)
    credits:         Mapped[int] = mapped_column(Integer, nullable=False)
    # Prix unique (one-time) créé dans Stripe : price_…
    stripe_price_id: Mapped[str] = mapped_column(String(64), nullable=False)
    active:          Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    sort_order:      Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at:      Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class Purchase(Base):
    __tablename__ = "purchases"

    id:          Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id:     Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    kind:        Mapped[str] = mapped_column(String(16), nullable=False)        # credits | subscription
    # Session Checkout (pack) ou facture (abonnement) : un achat n'est enregistré qu'une fois
    stripe_ref:  Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    stripe_payment_intent: Mapped[Optional[str]] = mapped_column(String(80), nullable=True, index=True)
    description: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    amount:      Mapped[int] = mapped_column(Integer, nullable=False)           # en cents
    currency:    Mapped[str] = mapped_column(String(3), nullable=False)
    credits:     Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    pack_id:     Mapped[Optional[int]] = mapped_column(Integer, nullable=True)   # pack vendu (sans clé étrangère : un pack peut être supprimé)
    status:      Mapped[str] = mapped_column(String(12), nullable=False, default="paid")   # paid | refunded
    created_at:  Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False, index=True)


class StripeEvent(Base):
    __tablename__ = "stripe_events"

    id:          Mapped[str] = mapped_column(String(255), primary_key=True)    # evt_…
    type:        Mapped[str] = mapped_column(String(64), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
