# app/billing/monetization.py
#
# Monétisation de la plateforme, réglée depuis le dashboard (clé « monetization »
# de app_config) :
#   enabled = True   boutique ouverte : abonnements et packs de crédits en vente
#   enabled = False  boutique fermée : plus aucun abonnement ni pack proposé ; la
#                    page « Don » la remplace et permet de soutenir la plateforme
# Les montants de don suggérés, le message affiché et un éventuel lien de don
# externe sont réglés au même endroit.
#
# Sans document en base : boutique ouverte (comportement d'avant).
# Un abonnement payé avant la fermeture continue chez Stripe : le joueur peut
# toujours le gérer ou le résilier (portail), les webhooks restent traités.
from __future__ import annotations

import logging
from typing import Optional

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.appconfig import service as config_service

logger = logging.getLogger(__name__)

MONETIZATION_KEY = "monetization"

DONATION_MIN = 100            # 1 $
DONATION_MAX = 50_000         # 500 $
DONATION_CURRENCY = "cad"
DEFAULT_AMOUNTS = [300, 500, 1000, 2000]


def _clean(v: Optional[str]) -> str:
    v = "".join(ch for ch in (v or "") if ch == "\n" or ch.isprintable())
    return v.strip()


class MonetizationRules(BaseModel):
    enabled: bool = True
    # Don : montants suggérés (cents), message de la page, lien externe facultatif
    donation_amounts: list[int] = Field(default_factory=lambda: list(DEFAULT_AMOUNTS), max_length=6)
    donation_message_fr: str = Field(default="", max_length=600)
    donation_message_en: str = Field(default="", max_length=600)
    donation_url: str = Field(default="", max_length=300)

    @field_validator("donation_amounts")
    @classmethod
    def _amounts(cls, v: list[int]) -> list[int]:
        out = sorted({int(a) for a in v})
        if not out:
            raise ValueError("Proposez au moins un montant de don.")
        if any(a < DONATION_MIN or a > DONATION_MAX for a in out):
            raise ValueError(f"Chaque montant va de {DONATION_MIN // 100} $ à {DONATION_MAX // 100} $.")
        return out

    @field_validator("donation_message_fr", "donation_message_en")
    @classmethod
    def _message(cls, v: str) -> str:
        return _clean(v)

    @field_validator("donation_url")
    @classmethod
    def _url(cls, v: str) -> str:
        v = _clean(v)
        if v and (not v.startswith("https://") or any(c.isspace() for c in v)):
            raise ValueError("Le lien de don doit commencer par https://")
        return v


def builtin_rules() -> MonetizationRules:
    return MonetizationRules()


async def get_rules(db: AsyncSession) -> MonetizationRules:
    row = await config_service.get_row(db, MONETIZATION_KEY)
    if row is None:
        return builtin_rules()
    try:
        return MonetizationRules.model_validate(row.value)
    except Exception as exc:                  # document abîmé : boutique ouverte, comme avant
        logger.error("Réglages de la monétisation invalides en base : %s", exc)
        return builtin_rules()


def public_view(rules: MonetizationRules, *, stripe_ready: bool) -> dict:
    """Ce que reçoivent les clients (GET /config) : rien de secret."""
    return {
        "enabled": rules.enabled,
        "donation": {
            "amounts": rules.donation_amounts,
            "min": DONATION_MIN,
            "max": DONATION_MAX,
            "currency": DONATION_CURRENCY.upper(),
            "message_fr": rules.donation_message_fr,
            "message_en": rules.donation_message_en,
            "url": rules.donation_url or None,
            # Don par carte (Stripe Checkout) seulement si Stripe est configuré
            "card": stripe_ready,
        },
    }
