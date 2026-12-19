# app/billing/router.py
#
#   GET  /billing/offers                 niveaux et packs en vente, avec leurs prix (public)
#   GET  /billing/me                     mon abonnement et mes achats
#   POST /billing/checkout               ouvre un paiement Stripe Checkout → {url}
#   POST /billing/donate                 ouvre un don Stripe Checkout (boutique fermée) → {url}
#   GET  /billing/checkout/{session_id}  retour de Stripe : confirme et verse (sans attendre le webhook)
#   POST /billing/sync                   relit mes achats chez Stripe (rattrapage)
#   GET  /billing/purchases/{id}/receipt reçu Stripe d'un achat → {url}
#   POST /billing/portal                 ouvre le portail client Stripe → {url}
#   POST /billing/webhook                événements Stripe (signature vérifiée)
#   GET  /billing/admin/health           vérifications de la configuration (admin)
#   POST /billing/admin/users/{id}/sync  rattrapage des achats d'un joueur (admin)
#   GET  /billing/admin/monetization     boutique ouverte ou page Don, réglages du don (admin)
#   PUT  /billing/admin/monetization     modifier ces réglages (admin)
#   POST /billing/admin/monetization/reset-tiers  tous les comptes au niveau gratuit (admin, clé de test)
from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.deps import log_action, require_admin
from app.auth.dependencies import get_current_user
from app.billing import monetization, service
from app.billing.models import CreditPack, Purchase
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
    monetization: bool = True          # False : boutique fermée par l'administrateur (page Don)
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

    @classmethod
    def of(cls, p: Purchase) -> "PurchaseOut":
        return cls(id=p.id, kind=p.kind, description=p.description, amount=p.amount, currency=p.currency,
                   credits=p.credits, status=p.status, created_at=_as_utc(p.created_at))


class ConfirmOut(BaseModel):
    state: Literal["done", "processing", "pending", "open", "expired"]
    kind: Literal["credits", "subscription", "donation"]
    purchase: Optional[PurchaseOut] = None
    credits: int                    # solde après
    subscription: "SubscriptionOut"


class SyncOut(BaseModel):
    recovered: int
    credits: int
    subscription: "SubscriptionOut"


class HealthCheckOut(BaseModel):
    key: str
    level: Literal["ok", "warn", "error"]
    title: str
    detail: str


class HealthOut(BaseModel):
    mode: Optional[str]
    webhook_url: str
    checks: list[HealthCheckOut]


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


class DonateIn(BaseModel):
    amount: int = Field(ge=monetization.DONATION_MIN, le=monetization.DONATION_MAX)    # cents
    language: Optional[str] = Field(default=None, max_length=8)


SHOP_CLOSED = "La boutique est fermée : les abonnements et les packs ne sont plus en vente."


def _subscription(user: User) -> SubscriptionOut:
    view = service.subscription_view(user)
    view["period_end"] = _as_utc(view["period_end"])
    return SubscriptionOut(**view)


def _error(exc: service.BillingError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=str(exc))


# ── Routes ────────────────────────────────────────────────────────

@router.get("/offers", response_model=OffersOut, summary="Niveaux et packs en vente")
async def offers(response: Response, db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=60"
    if not (await monetization.get_rules(db)).enabled:
        return OffersOut(enabled=False, monetization=False, terms_version=service.TERMS_VERSION, tiers=[], packs=[])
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
        # Chaque prix va dans la case de sa vraie périodicité (lue chez Stripe), quel que
        # soit le champ où il a été collé ; un prix ponctuel ou « tous les 3 mois » est ignoré.
        found = [prices.get(p) for p in (t.stripe_price_monthly, t.stripe_price_yearly) if p and prices.get(p)]
        month = next((x for x in found if x["interval"] == "month"), None)
        year = next((x for x in found if x["interval"] == "year"), None)
        if not month and not year:
            continue
        tier_out.append(TierOfferOut(
            id=t.id, name_fr=t.name_fr, name_en=t.name_en, description_fr=t.description_fr,
            description_en=t.description_en, color=t.color, badge=t.badge, monthly_credits=t.monthly_credits,
            month=PriceOut(**month) if month else None, year=PriceOut(**year) if year else None,
        ))
    pack_out = [PackOfferOut(id=p.id, name_fr=p.name_fr, name_en=p.name_en, credits=p.credits,
                             price=PriceOut(**prices[p.stripe_price_id]))
                for p in packs if p.stripe_price_id in prices and not prices[p.stripe_price_id]["interval"]]
    return OffersOut(enabled=True, terms_version=service.TERMS_VERSION, tiers=tier_out, packs=pack_out)


@router.get("/me", response_model=BillingMeOut, summary="Mon abonnement et mes achats")
async def billing_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(Purchase).where(Purchase.user_id == user.id).order_by(Purchase.created_at.desc(), Purchase.id.desc()).limit(100)
    )).scalars()
    return BillingMeOut(
        subscription=_subscription(user),
        terms_accepted_version=user.terms_accepted_version,
        purchases=[PurchaseOut.of(p) for p in rows],
    )


@router.post("/checkout", response_model=UrlOut, summary="Ouvrir un paiement Stripe")
async def checkout(body: CheckoutIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if not (await monetization.get_rules(db)).enabled:
        raise HTTPException(status_code=403, detail=SHOP_CLOSED)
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


@router.post("/donate", response_model=UrlOut, summary="Faire un don (boutique fermée)")
async def donate(body: DonateIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if (await monetization.get_rules(db)).enabled:
        raise HTTPException(status_code=409, detail="Les dons sont proposés quand la boutique est fermée.")
    try:
        return UrlOut(url=await service.checkout_donation(db, user, body.amount, body.language))
    except service.BillingError as exc:
        raise _error(exc)


@router.post("/portal", response_model=UrlOut, summary="Gérer mon abonnement (portail Stripe)")
async def portal(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    try:
        return UrlOut(url=await service.portal_url(db, user))
    except service.BillingError as exc:
        raise _error(exc)


@router.get("/checkout/{session_id}", response_model=ConfirmOut, summary="Retour de Stripe : confirmer le paiement")
async def confirm(session_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """
    Appelé par la page de retour, plusieurs fois au besoin : relit la session chez
    Stripe et verse les crédits ou active le niveau dès que Stripe dit « payé ».
    """
    try:
        result = await service.confirm_checkout(db, user, session_id)
    except service.BillingError as exc:
        raise _error(exc)
    await db.flush()
    await db.refresh(user)
    return ConfirmOut(state=result["state"], kind=result["kind"],
                      purchase=PurchaseOut.of(result["purchase"]) if result["purchase"] else None,
                      credits=user.credits or 0, subscription=_subscription(user))


# Rattrapage à la demande : au plus une fois toutes les 20 secondes par joueur
_last_sync: dict[int, float] = {}
SYNC_EVERY = 20.0


@router.post("/sync", response_model=SyncOut, summary="Relire mes achats chez Stripe")
async def sync(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now = time.monotonic()
    if now - _last_sync.get(user.id, -SYNC_EVERY) < SYNC_EVERY:
        raise HTTPException(status_code=429, detail="Patientez quelques secondes avant de réessayer.")
    _last_sync[user.id] = now
    try:
        recovered = await service.sync_customer(db, user)
    except service.BillingError as exc:
        raise _error(exc)
    except Exception as exc:
        logger.warning("Rattrapage du joueur %d impossible : %s", user.id, exc)
        raise HTTPException(status_code=502, detail="Stripe ne répond pas pour le moment. Réessayez plus tard.")
    await db.flush()
    await db.refresh(user)
    return SyncOut(recovered=recovered, credits=user.credits or 0, subscription=_subscription(user))


@router.get("/purchases/{purchase_id}/receipt", response_model=UrlOut, summary="Reçu Stripe d'un achat")
async def receipt(purchase_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    purchase = await db.get(Purchase, purchase_id)
    if purchase is None or purchase.user_id != user.id:
        raise HTTPException(status_code=404, detail="Achat introuvable.")
    try:
        return UrlOut(url=await service.receipt_url(purchase))
    except service.BillingError as exc:
        raise _error(exc)


# ── Administration ────────────────────────────────────────────────

def _api_base(request: Request) -> str:
    """Adresse publique de l'API (derrière le proxy de Railway, l'hôte vient des en-têtes)."""
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    return f"{proto.split(',')[0].strip()}://{host.split(',')[0].strip()}"


@router.get("/admin/health", response_model=HealthOut, summary="Santé des paiements (admin)")
async def admin_health(request: Request, _admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return HealthOut(**await service.health(db, _api_base(request)))


@router.post("/admin/users/{user_id}/sync", response_model=SyncOut, summary="Rattraper les achats d'un joueur (admin)")
async def admin_sync(user_id: int, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="Joueur introuvable.")
    try:
        recovered = await service.sync_customer(db, user)
    except service.BillingError as exc:
        raise _error(exc)
    except Exception as exc:
        logger.warning("Rattrapage du joueur %d impossible : %s", user.id, exc)
        raise HTTPException(status_code=502, detail="Stripe ne répond pas pour le moment.")
    log_action(db, admin, "billing.sync", target_type="user", target_id=user.id, details={"recovered": recovered})
    await db.flush()
    await db.refresh(user)
    return SyncOut(recovered=recovered, credits=user.credits or 0, subscription=_subscription(user))


# ── Monétisation (dashboard) ──────────────────────────────────────

from app.appconfig import service as config_service  # noqa: E402


class MonetizationAdminOut(BaseModel):
    rules: dict
    custom: bool
    updated_at: Optional[datetime] = None
    updated_by_name: Optional[str] = None
    mode: Optional[str]                 # test | live | None (Stripe non configuré)
    limits: dict
    stats: dict


class MonetizationAdminIn(monetization.MonetizationRules):
    note: Optional[str] = Field(default=None, max_length=200)


class ResetTiersIn(BaseModel):
    confirm: str                        # « GRATUIT » : protège d'un clic malheureux
    forget_customers: bool = True


class ResetTiersOut(BaseModel):
    result: dict
    state: MonetizationAdminOut


async def _monetization_out(db: AsyncSession) -> MonetizationAdminOut:
    from sqlalchemy import func
    config_service.invalidate()
    rules = await monetization.get_rules(db)
    row = await db.get(config_service.AppConfig, monetization.MONETIZATION_KEY)
    name = None
    if row is not None and row.updated_by:
        admin = await db.get(User, row.updated_by)
        name = admin.display_name if admin else None

    async def count(*where) -> int:
        return (await db.execute(select(func.count(User.id)).where(*where))).scalar_one()

    donations = (await db.execute(
        select(Purchase.currency, func.count(Purchase.id), func.coalesce(func.sum(Purchase.amount), 0))
        .where(Purchase.kind == "donation", Purchase.status == "paid").group_by(Purchase.currency)
    )).all()
    stats = {
        "paid_subscriptions": await count(User.stripe_subscription_id.is_not(None),
                                          User.stripe_status.in_(service.ACTIVE_STATUSES)),
        "admin_tiers": await count(User.tier_id.is_not(None), User.tier_source == "admin"),
        "with_tier": await count(User.tier_id.is_not(None)),
        "stripe_customers": await count(User.stripe_customer_id.is_not(None)),
        "donations": [{"currency": c, "count": n, "amount": int(a)} for c, n, a in donations],
    }
    return MonetizationAdminOut(
        rules=rules.model_dump(), custom=row is not None,
        updated_at=_as_utc(row.updated_at) if row else None, updated_by_name=name,
        mode=service.key_mode() if service.enabled() else None,
        limits={"min": monetization.DONATION_MIN, "max": monetization.DONATION_MAX,
                "currency": monetization.DONATION_CURRENCY.upper()},
        stats=stats,
    )


@router.get("/admin/monetization", response_model=MonetizationAdminOut, summary="Monétisation (admin)")
async def get_monetization(_admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    return await _monetization_out(db)


@router.put("/admin/monetization", response_model=MonetizationAdminOut, summary="Modifier la monétisation (admin)")
async def put_monetization(body: MonetizationAdminIn, admin: User = Depends(require_admin),
                           db: AsyncSession = Depends(get_db)):
    config_service.invalidate()
    before = (await monetization.get_rules(db)).model_dump()
    rules = monetization.MonetizationRules(**body.model_dump(exclude={"note"}))
    after = rules.model_dump()
    await config_service.save(db, monetization.MONETIZATION_KEY, after, admin.id)
    details: dict = {"changed": [k for k in after if after[k] != before[k]], "enabled": rules.enabled}
    if body.note and body.note.strip():
        details["reason"] = body.note.strip()[:200]
    action = ("config.monetization" if before["enabled"] == rules.enabled
              else "config.monetization_on" if rules.enabled else "config.monetization_off")
    log_action(db, admin, action, target_type="config", details=details)
    await db.flush()
    return await _monetization_out(db)


@router.post("/admin/monetization/reset-tiers", response_model=ResetTiersOut,
             summary="Remettre tous les comptes au niveau gratuit (admin, mode test)")
async def reset_tiers(body: ResetTiersIn, admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    if body.confirm.strip().upper() != "GRATUIT":
        raise HTTPException(status_code=422, detail="Tapez GRATUIT pour confirmer.")
    try:
        result = await service.reset_all_to_free(db, forget_customers=body.forget_customers)
    except service.BillingError as exc:
        raise _error(exc)
    log_action(db, admin, "billing.reset_tiers", target_type="config",
               details={**result, "forget_customers": body.forget_customers})
    await db.flush()
    return ResetTiersOut(result=result, state=await _monetization_out(db))


# Journal d'audit : au plus une ligne par minute pour les webhooks refusés
from app.audit.service import Throttle as _Throttle  # noqa: E402
_webhook_audit = _Throttle(60)


@router.post("/webhook", include_in_schema=False)
async def webhook(request: Request, db: AsyncSession = Depends(get_db)):
    secrets = service.webhook_secrets()
    if not secrets:
        logger.error("Webhook Stripe reçu, mais STRIPE_WEBHOOK_SECRET est vide : événement refusé")
        raise HTTPException(status_code=503, detail="Webhook Stripe non configuré.")
    payload = await request.body()
    import stripe
    signature = request.headers.get("stripe-signature")
    for secret in secrets:
        try:
            stripe.Webhook.construct_event(payload, signature, secret)
            break
        except (ValueError, stripe.SignatureVerificationError):
            continue
    else:
        logger.error("Webhook Stripe refusé : signature invalide (le whsec_ ne correspond pas à ce webhook "
                     "ou au mode test/réel)")
        from app.audit import service as audit
        if _webhook_audit.allow("rejected"):
            audit.record(db, "security.webhook_rejected", keep_on_error=True, details={"source": "stripe"})
        raise HTTPException(status_code=400, detail="Signature invalide.")
    event = json.loads(payload)
    if "data" not in event or str(event.get("object", "")).startswith("v2."):
        # Destination « charge utile légère » (thin) : non prise en charge
        logger.error("Événement Stripe %s ignoré : choisir la charge utile « instantané » (snapshot)", event.get("type"))
        return {"received": True}
    try:
        processed = await service.handle_event(db, event)
    except Exception:
        logger.exception("Stripe %s %s : erreur de traitement (Stripe réessaiera)", event.get("type"), event.get("id"))
        raise
    logger.info("Stripe %s %s%s", event.get("type"), event.get("id"), "" if processed else " (déjà traité)")
    return {"received": True}
