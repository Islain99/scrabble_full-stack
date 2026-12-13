# app/billing/router.py
#
#   GET  /billing/offers     niveaux et packs en vente, avec leurs prix (public)
#   GET  /billing/me         mon abonnement et mes achats
#   POST /billing/checkout   ouvre un paiement Stripe Checkout → {url}
#   POST /billing/portal     ouvre le portail client Stripe → {url}
#   POST /billing/webhook    événements Stripe (signature vérifiée)
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.billing import service
from app.billing.models import CreditPack, Purchase
from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import User
from app.economy import service as economy
from app.economy.models import SubscriptionTier

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/billing", tags=["Paiements"])


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ── Schémas ───────────────────────────────────────────────────────

class PriceOut(BaseModel):
    amount: int                    # cents
    currency: str
    interval: Optional[str] = None


class TierOfferOut(BaseModel):
    id: int
    name_fr: str
    name_en: str
    description_fr: str
    description_en: str
    color: str
    badge: str
    monthly_credits: int
    month: Optional[PriceOut] = None
    year: Optional[PriceOut] = None


class PackOfferOut(BaseModel):
    id: int
    name_fr: str
    name_en: str
    credits: int
    price: PriceOut


class OffersOut(BaseModel):
    enabled: bool
    terms_version: str
    tiers: list[TierOfferOut]
    packs: list[PackOfferOut]


class SubscriptionOut(BaseModel):
    tier_id: Optional[int]
    source: Optional[str]
    status: Optional[str]
    cancel_at_period_end: bool
    period_end: Optional[datetime]
    can_manage: bool


class PurchaseOut(BaseModel):
    id: int
    kind: str
    description: str
    amount: int
    currency: str
    credits: int
    status: str
    created_at: datetime


class BillingMeOut(BaseModel):
    subscription: SubscriptionOut
    terms_accepted_version: Optional[str]
    purchases: list[PurchaseOut]


class CheckoutIn(BaseModel):
    kind: Literal["subscription", "credits"]
    tier_id: Optional[int] = None
    interval: Literal["month", "year"] = "month"
    pack_id: Optional[int] = None
    terms_version: str = Field(min_length=1, max_length=16)
    language: Optional[str] = Field(default=None, max_length=8)

    @model_validator(mode="after")
    def _target(self):
        if self.kind == "subscription" and self.tier_id is None:
            raise ValueError("tier_id requis pour un abonnement.")
        if self.kind == "credits" and self.pack_id is None:
            raise ValueError("pack_id requis pour un pack de crédits.")
        return self


class UrlOut(BaseModel):
    url: str


def _error(exc: service.BillingError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=str(exc))


# ── Routes ────────────────────────────────────────────────────────

@router.get("/offers", response_model=OffersOut, summary="Niveaux et packs en vente")
async def offers(response: Response, db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=60"
    if not service.enabled():
        return OffersOut(enabled=False, terms_version=service.TERMS_VERSION, tiers=[], packs=[])
    tiers = [t for t in await economy.tiers(db) if not t.is_default and (t.stripe_price_monthly or t.stripe_price_yearly)]
    packs = list((await db.execute(
        select(CreditPack).where(CreditPack.active.is_(True)).order_by(CreditPack.sort_order, CreditPack.id)
    )).scalars())
    prices = await service.price_info(
        [p for t in tiers for p in (t.stripe_price_monthly, t.stripe_price_yearly)] + [p.stripe_price_id for p in packs]
    )
    tier_out = []
    for t in tiers:
        month, year = prices.get(t.stripe_price_monthly or ""), prices.get(t.stripe_price_yearly or "")
        if not month and not year:
            continue
        tier_out.append(TierOfferOut(
            id=t.id, name_fr=t.name_fr, name_en=t.name_en, description_fr=t.description_fr,
            description_en=t.description_en, color=t.color, badge=t.badge, monthly_credits=t.monthly_credits,
            month=PriceOut(**month) if month else None, year=PriceOut(**year) if year else None,
        ))
    pack_out = [PackOfferOut(id=p.id, name_fr=p.name_fr, name_en=p.name_en, credits=p.credits,
                             price=PriceOut(**prices[p.stripe_price_id]))
                for p in packs if p.stripe_price_id in prices]
    return OffersOut(enabled=True, terms_version=service.TERMS_VERSION, tiers=tier_out, packs=pack_out)


@router.get("/me", response_model=BillingMeOut, summary="Mon abonnement et mes achats")
async def billing_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(Purchase).where(Purchase.user_id == user.id).order_by(Purchase.id.desc()).limit(50)
    )).scalars()
    view = service.subscription_view(user)
    view["period_end"] = _as_utc(view["period_end"])
    return BillingMeOut(
        subscription=SubscriptionOut(**view),
        terms_accepted_version=user.terms_accepted_version,
        purchases=[PurchaseOut(id=p.id, kind=p.kind, description=p.description, amount=p.amount,
                               currency=p.currency, credits=p.credits, status=p.status,
                               created_at=_as_utc(p.created_at)) for p in rows],
    )


@router.post("/checkout", response_model=UrlOut, summary="Ouvrir un paiement Stripe")
async def checkout(body: CheckoutIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    try:
        if body.kind == "subscription":
            tier = await db.get(SubscriptionTier, body.tier_id)
            if tier is None:
                raise service.BillingError("Niveau introuvable.", 404)
            url = await service.checkout_subscription(db, user, tier, body.interval, body.terms_version, body.language)
        else:
            pack = await db.get(CreditPack, body.pack_id)
            if pack is None:
                raise service.BillingError("Pack introuvable.", 404)
            url = await service.checkout_credits(db, user, pack, body.terms_version, body.language)
    except service.BillingError as exc:
        raise _error(exc)
    return UrlOut(url=url)


@router.post("/portal", response_model=UrlOut, summary="Gérer mon abonnement (portail Stripe)")
async def portal(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    try:
        return UrlOut(url=await service.portal_url(db, user))
    except service.BillingError as exc:
        raise _error(exc)


@router.post("/webhook", include_in_schema=False)
async def webhook(request: Request, db: AsyncSession = Depends(get_db)):
    secret = get_settings().STRIPE_WEBHOOK_SECRET
    if not secret:
        raise HTTPException(status_code=503, detail="Webhook Stripe non configuré.")
    payload = await request.body()
    import stripe
    try:
        stripe.Webhook.construct_event(payload, request.headers.get("stripe-signature"), secret)
    except (ValueError, stripe.SignatureVerificationError):
        raise HTTPException(status_code=400, detail="Signature invalide.")
    event = json.loads(payload)
    processed = await service.handle_event(db, event)
    logger.info("Stripe %s %s%s", event.get("type"), event.get("id"), "" if processed else " (déjà traité)")
    return {"received": True}
