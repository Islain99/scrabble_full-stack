# app/billing/service.py
#
# Paiements avec Stripe.
#
#   - Abonnements : Stripe Checkout (mode subscription), puis le webhook tient le
#     niveau du joueur à jour (customer.subscription.*). Chaque facture payée
#     verse les crédits mensuels du niveau (invoice.paid).
#   - Packs de crédits : Checkout (mode payment) ; les crédits sont versés quand
#     Stripe confirme le paiement (lu chez Stripe, jamais sur la foi du navigateur).
#   - Gestion de l'abonnement (carte, résiliation, factures) : portail client Stripe.
#   - Au retour de Stripe, l'application confirme elle-même le paiement
#     (confirm_checkout) : le joueur reçoit ses crédits et son niveau sans attendre
#     le webhook. Le webhook reste nécessaire pour les renouvellements, les
#     résiliations et les remboursements. Les deux chemins sont idempotents.
#   - sync_customer rattrape tout achat manqué (webhook absent ou en panne).
#   - Dons (boutique fermée, voir monetization.py) : Checkout (mode payment) à
#     montant libre ; enregistrés comme achats « donation », sans crédits.
#   - reset_all_to_free (dashboard, clé de test seulement) : tous les comptes
#     reviennent au niveau gratuit, abonnements de test résiliés chez Stripe.
#
# Les prix (montant, devise, périodicité) vivent dans Stripe ; l'application ne
# garde que leurs identifiants (price_…). Aucun numéro de carte ne passe par nous.
from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.models import CreditPack, Purchase, StripeEvent
from app.core.config import get_settings
from app.db.models import User
from app.economy import service as economy
from app.economy.models import SubscriptionTier

logger = logging.getLogger(__name__)

# Version des conditions d'utilisation (date du texte, frontend/src/i18n/terms.js)
TERMS_VERSION = "2026-12-19"

# Un renouvellement peut arriver avec un peu de retard : le niveau reste actif
# quelques jours après la fin de période, le temps que Stripe confirme le paiement.
GRACE = timedelta(days=3)
ACTIVE_STATUSES = {"active", "trialing", "past_due"}
ENDED_STATUSES = {"canceled", "unpaid", "incomplete_expired"}


class BillingError(Exception):
    """Erreur à montrer au joueur (message en français, code HTTP)."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


# ── Client Stripe ─────────────────────────────────────────────────

_client = None
_client_key = None


def enabled() -> bool:
    return bool(get_settings().STRIPE_SECRET_KEY)


def client():
    """Client Stripe (httpx : appels asynchrones). Remplacé dans les tests."""
    global _client, _client_key
    key = get_settings().STRIPE_SECRET_KEY
    if not key:
        raise BillingError("Les paiements ne sont pas configurés.", 503)
    if _client is None or _client_key != key:
        import stripe
        _client = stripe.StripeClient(key, http_client=stripe.HTTPXClient())
        _client_key = key
    return _client


def _get(obj: Any, *path: str, default=None):
    """Lecture sûre dans un objet Stripe (dict imbriqués)."""
    cur = obj
    for key in path:
        if cur is None:
            return default
        try:
            cur = cur[key]
        except (KeyError, TypeError, IndexError):
            return default
    return default if cur is None else cur


def _ts(value: Optional[int]) -> Optional[datetime]:
    return datetime.fromtimestamp(int(value), tz=timezone.utc) if value else None


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ── Prix affichés (lus dans Stripe, gardés 10 minutes) ────────────

_price_cache: dict[str, tuple[float, dict]] = {}
PRICE_TTL = 600


async def price_info(price_ids: list[str]) -> dict[str, dict]:
    """{price_id: {amount, currency, interval}} ; un prix introuvable est omis."""
    out: dict[str, dict] = {}
    now = time.monotonic()
    for pid in {p for p in price_ids if p}:
        hit = _price_cache.get(pid)
        if hit and now - hit[0] < PRICE_TTL:
            out[pid] = hit[1]
            continue
        try:
            price = await client().v1.prices.retrieve_async(pid)
        except Exception as exc:                  # prix supprimé, clé de test ↔ prod…
            logger.warning("Prix Stripe %s illisible : %s", pid, exc)
            continue
        if not _get(price, "active", default=True):
            continue
        interval = _get(price, "recurring", "interval")
        if interval and int(_get(price, "recurring", "interval_count", default=1)) != 1:
            interval = f"{interval}*{_get(price, 'recurring', 'interval_count')}"   # ex. tous les 3 mois : non vendu
        info = {
            "amount": _get(price, "unit_amount", default=0),
            "currency": str(_get(price, "currency", default="cad")).upper(),
            "interval": interval,
        }
        _price_cache[pid] = (now, info)
        out[pid] = info
    return out


def clear_price_cache() -> None:
    _price_cache.clear()


# ── Checkout et portail ───────────────────────────────────────────

def _locale(language: Optional[str]) -> str:
    return "en" if (language or "").startswith("en") else "fr-CA"


def _stripe_error(exc: Exception) -> Optional[BillingError]:
    """Erreur Stripe → message lisible (sinon la page n'affiche qu'une erreur générique)."""
    import stripe
    if not isinstance(exc, stripe.StripeError):
        return None
    logger.error("Stripe a refusé la demande : %s", exc)
    detail = getattr(exc, "user_message", None) or str(exc)
    return BillingError(f"Stripe a refusé la demande : {detail}", 502)


def _missing_customer(exc: Exception) -> bool:
    """Client Stripe inconnu (autre compte, autre mode test/réel, ou supprimé)."""
    import stripe
    return (isinstance(exc, stripe.InvalidRequestError)
            and getattr(exc, "code", None) == "resource_missing"
            and getattr(exc, "param", None) == "customer")


async def _create_checkout(db: AsyncSession, user: User, params: dict) -> str:
    """Ouvre une session Checkout ; recrée le client Stripe s'il n'existe plus."""
    for attempt in (1, 2):
        try:
            session = await client().v1.checkout.sessions.create_async(params=params)
            return session["url"]
        except Exception as exc:
            if attempt == 1 and _missing_customer(exc):
                logger.warning("Client Stripe %s introuvable pour le joueur %s : recréé",
                               user.stripe_customer_id, user.id)
                user.stripe_customer_id = None
                params = params | {"customer": await ensure_customer(db, user)}
                continue
            raise (_stripe_error(exc) or exc) from exc
    raise BillingError("Stripe ne répond pas pour le moment.", 502)


async def ensure_customer(db: AsyncSession, user: User) -> str:
    if user.stripe_customer_id:
        return user.stripe_customer_id
    try:
        customer = await client().v1.customers.create_async(params={
            "email": user.email,
            "metadata": {"user_id": str(user.id)},
        })
    except Exception as exc:
        raise (_stripe_error(exc) or exc) from exc
    user.stripe_customer_id = customer["id"]
    await db.flush()
    return user.stripe_customer_id


def _return_urls(page: str = "shop") -> tuple[str, str]:
    # Stripe remplace {CHECKOUT_SESSION_ID} ; il est placé dans la vraie chaîne de
    # requête (avant le #) pour que la page de retour puisse confirmer le paiement.
    base = get_settings().public_app_url
    return (f"{base}/?checkout_session={{CHECKOUT_SESSION_ID}}#/{page}?checkout=success",
            f"{base}/#/{page}?checkout=canceled")


def _accept_terms(user: User, version: str) -> None:
    if version != TERMS_VERSION:
        raise BillingError("Accepte les conditions d'utilisation à jour avant de payer.", 409)
    user.terms_accepted_version = TERMS_VERSION
    user.terms_accepted_at = datetime.now(timezone.utc)


def _common_params(user: User, customer: str, language: Optional[str], page: str = "shop") -> dict:
    success, cancel = _return_urls(page)
    params: dict[str, Any] = {
        "customer": customer,
        "client_reference_id": str(user.id),
        "success_url": success,
        "cancel_url": cancel,
        "locale": _locale(language),
        "allow_promotion_codes": True,
    }
    if get_settings().STRIPE_AUTOMATIC_TAX:
        params["automatic_tax"] = {"enabled": True}
        params["customer_update"] = {"address": "auto", "name": "auto"}
        params["billing_address_collection"] = "required"
    return params


def has_active_subscription(user: User) -> bool:
    return bool(user.stripe_subscription_id) and (user.stripe_status in ACTIVE_STATUSES)


async def checkout_subscription(db: AsyncSession, user: User, tier: SubscriptionTier, interval: str,
                                terms_version: str, language: Optional[str]) -> str:
    price = tier.stripe_price_yearly if interval == "year" else tier.stripe_price_monthly
    if tier.is_default or not price:
        raise BillingError("Ce niveau n'est pas en vente pour cette période.", 404)
    if has_active_subscription(user):
        raise BillingError("Tu as déjà un abonnement : change de niveau depuis « Gérer mon abonnement ».", 409)
    _accept_terms(user, terms_version)
    customer = await ensure_customer(db, user)
    meta = {"user_id": str(user.id), "tier_id": str(tier.id), "kind": "subscription"}
    params = _common_params(user, customer, language) | {
        "mode": "subscription",
        "line_items": [{"price": price, "quantity": 1}],
        "metadata": meta,
        "subscription_data": {"metadata": meta},
    }
    return await _create_checkout(db, user, params)


async def checkout_credits(db: AsyncSession, user: User, pack: CreditPack, terms_version: str,
                           language: Optional[str]) -> str:
    if not pack.active:
        raise BillingError("Ce pack n'est plus en vente.", 404)
    _accept_terms(user, terms_version)
    customer = await ensure_customer(db, user)
    params = _common_params(user, customer, language) | {
        "mode": "payment",
        "line_items": [{"price": pack.stripe_price_id, "quantity": 1}],
        "metadata": {"user_id": str(user.id), "pack_id": str(pack.id), "kind": "credits"},
        "invoice_creation": {"enabled": True},          # reçu PDF envoyé par Stripe
    }
    return await _create_checkout(db, user, params)


DONATION_NAME = {"fr": "Soutien à Verbatile", "en": "Support Verbatile"}


async def checkout_donation(db: AsyncSession, user: User, amount: int, language: Optional[str]) -> str:
    """Don à montant libre (boutique fermée) : paiement unique, aucun crédit en échange."""
    from app.billing import monetization
    if not monetization.DONATION_MIN <= amount <= monetization.DONATION_MAX:
        raise BillingError(f"Le don va de {monetization.DONATION_MIN // 100} $ à {monetization.DONATION_MAX // 100} $.", 422)
    customer = await ensure_customer(db, user)
    name = DONATION_NAME["en" if (language or "").startswith("en") else "fr"]
    params = _common_params(user, customer, language, page="donate") | {
        "mode": "payment",
        "submit_type": "donate",
        "line_items": [{"quantity": 1, "price_data": {
            "currency": monetization.DONATION_CURRENCY,
            "unit_amount": amount,
            "product_data": {"name": name},
        }}],
        "metadata": {"user_id": str(user.id), "kind": "donation"},
        "invoice_creation": {"enabled": True},          # reçu envoyé par Stripe
    }
    params.pop("allow_promotion_codes", None)
    return await _create_checkout(db, user, params)


async def portal_url(db: AsyncSession, user: User) -> str:
    if not user.stripe_customer_id:
        raise BillingError("Aucun achat enregistré pour ce compte.", 404)
    base = get_settings().public_app_url
    try:
        session = await client().v1.billing_portal.sessions.create_async(params={
            "customer": user.stripe_customer_id,
            "return_url": f"{base}/#/shop",
        })
    except Exception as exc:
        raise (_stripe_error(exc) or exc) from exc
    return session["url"]


async def cancel_subscription(subscription_id: Optional[str]) -> None:
    """Suppression du compte : l'abonnement s'arrête tout de suite (aucun nouveau prélèvement)."""
    if not subscription_id or not enabled():
        return
    try:
        await client().v1.subscriptions.cancel_async(subscription_id)
        logger.info("Abonnement Stripe %s résilié (suppression du compte)", subscription_id)
    except Exception as exc:
        logger.error("Résiliation Stripe de %s impossible : %s", subscription_id, exc)


# ── Webhook ───────────────────────────────────────────────────────

async def _user_for(db: AsyncSession, obj: dict) -> Optional[User]:
    user_id = _get(obj, "metadata", "user_id") or _get(obj, "client_reference_id")
    if user_id and str(user_id).isdigit():
        user = await db.get(User, int(user_id))
        if user:
            return user
    customer = _get(obj, "customer")
    if isinstance(customer, dict):
        customer = customer.get("id")
    if customer:
        return (await db.execute(select(User).where(User.stripe_customer_id == customer))).scalar_one_or_none()
    return None


async def _tier_for_price(db: AsyncSession, price_id: Optional[str]) -> tuple[Optional[SubscriptionTier], int]:
    """(niveau, mois couverts) pour un prix récurrent."""
    if not price_id:
        return None, 1
    tier = (await db.execute(select(SubscriptionTier).where(or_(
        SubscriptionTier.stripe_price_monthly == price_id,
        SubscriptionTier.stripe_price_yearly == price_id,
    )))).scalars().first()
    if tier is None:
        return None, 1
    return tier, 12 if tier.stripe_price_yearly == price_id else 1


def _subscription_price(sub: dict) -> Optional[str]:
    return _get(sub, "items", "data", 0, "price", "id")


def _period_end(sub: dict) -> Optional[datetime]:
    # Depuis l'API 2025-03, la fin de période est portée par chaque élément
    return _ts(_get(sub, "items", "data", 0, "current_period_end") or _get(sub, "current_period_end"))


async def sync_subscription(db: AsyncSession, sub: dict) -> None:
    user = await _user_for(db, sub)
    if user is None:
        logger.warning("Abonnement %s : joueur introuvable", _get(sub, "id"))
        return
    sub_id, status = _get(sub, "id"), _get(sub, "status")
    if not user.stripe_customer_id and _get(sub, "customer"):
        user.stripe_customer_id = _get(sub, "customer")

    tier, _months = await _tier_for_price(db, _subscription_price(sub))
    cancel_at_end = bool(_get(sub, "cancel_at_period_end", default=False)) and status in ACTIVE_STATUSES
    if (status != user.stripe_status or sub_id != user.stripe_subscription_id
            or cancel_at_end != bool(user.stripe_cancel_at_period_end)):
        from app.audit import service as audit
        audit.record(db, "billing.subscription", actor=user, details={
            "status": status, "previous": user.stripe_status, "tier": tier.slug if tier else None,
            "cancel_at_period_end": cancel_at_end or None,
        })
    if status in ACTIVE_STATUSES:
        if tier is None:
            logger.error("Abonnement %s : prix %s relié à aucun niveau", sub_id, _subscription_price(sub))
            return
        end = _period_end(sub)
        user.tier_id = tier.id
        user.tier_expires_at = end + GRACE if end else None
        user.tier_source = "stripe"
        user.stripe_subscription_id = sub_id
        user.stripe_status = status
        user.stripe_cancel_at_period_end = bool(_get(sub, "cancel_at_period_end", default=False))
    elif user.stripe_subscription_id in (None, sub_id):
        # Seul l'abonnement en cours du joueur peut lui retirer son niveau
        user.stripe_subscription_id = sub_id
        user.stripe_status = status
        user.stripe_cancel_at_period_end = False
        if status in ENDED_STATUSES and user.tier_source == "stripe":
            user.tier_id = None
            user.tier_expires_at = None
            user.tier_source = None


async def _record_purchase(db: AsyncSession, user: User, **fields) -> Optional[Purchase]:
    """Enregistre un achat ; None s'il l'est déjà (même référence Stripe)."""
    if (await db.execute(select(Purchase).where(Purchase.stripe_ref == fields["stripe_ref"]))).scalar_one_or_none():
        return None
    purchase = Purchase(user_id=user.id, **fields)
    try:
        async with db.begin_nested():
            db.add(purchase)
            await db.flush()
    except IntegrityError:
        return None
    from app.audit import service as audit
    audit.record(db, "billing.purchase", actor=user, target_type="purchase", target_id=purchase.id, details={
        "kind": purchase.kind, "description": purchase.description, "amount": purchase.amount,
        "currency": purchase.currency, "credits": purchase.credits or None,
    })
    return purchase


async def _donation_paid(db: AsyncSession, session: dict) -> None:
    """Don payé : enregistré dans les achats du joueur (aucun crédit)."""
    user = await _user_for(db, session)
    if user is None:
        logger.error("Don %s : joueur introuvable", _get(session, "id"))
        return
    purchase = await _record_purchase(
        db, user, kind="donation", stripe_ref=_get(session, "id"),
        stripe_payment_intent=_get(session, "payment_intent"),
        description="Don", amount=_get(session, "amount_total", default=0),
        currency=str(_get(session, "currency", default="cad")).upper(), credits=0,
    )
    if purchase is not None:
        logger.info("Don de %d cents du joueur %d", purchase.amount, user.id)


async def _credits_paid(db: AsyncSession, session: dict) -> None:
    """Pack de crédits payé : achat enregistré, crédits versés (une seule fois). Un don passe aussi par ici."""
    if _get(session, "payment_status") not in ("paid", "no_payment_required"):
        return                                    # paiement différé : checkout.session.async_payment_succeeded
    if _get(session, "metadata", "kind") == "donation":
        await _donation_paid(db, session)
        return
    user = await _user_for(db, session)
    pack_id = _get(session, "metadata", "pack_id")
    pack = await db.get(CreditPack, int(pack_id)) if pack_id and str(pack_id).isdigit() else None
    if user is None or pack is None:
        logger.error("Session %s : joueur ou pack introuvable", _get(session, "id"))
        return
    purchase = await _record_purchase(
        db, user, kind="credits", stripe_ref=_get(session, "id"),
        stripe_payment_intent=_get(session, "payment_intent"),
        description=pack.name_fr, amount=_get(session, "amount_total", default=0),
        currency=str(_get(session, "currency", default="cad")).upper(), credits=pack.credits, pack_id=pack.id,
    )
    if purchase is not None:
        await economy.apply(db, user, pack.credits, "purchase", ref=_get(session, "id"), note=pack.name_fr)
        logger.info("Pack %s payé par le joueur %d (+%d crédits)", pack.slug, user.id, pack.credits)


def _invoice_subscription(inv: dict) -> Optional[str]:
    return (_get(inv, "subscription")
            or _get(inv, "parent", "subscription_details", "subscription"))


def _invoice_price(inv: dict) -> Optional[str]:
    line = _get(inv, "lines", "data", 0)
    return _get(line, "price", "id") or _get(line, "pricing", "price_details", "price")


async def _invoice_paid(db: AsyncSession, inv: dict) -> None:
    """Facture d'abonnement payée : achat enregistré et crédits du mois (ou de l'année)."""
    if not _invoice_subscription(inv):
        return                                    # facture d'un pack : déjà traité par Checkout
    user = await _user_for(db, inv)
    if user is None:
        logger.warning("Facture %s : joueur introuvable", _get(inv, "id"))
        return
    amount = _get(inv, "amount_paid", default=0)
    tier, months = await _tier_for_price(db, _invoice_price(inv))
    credits = (tier.monthly_credits * months) if (tier and amount > 0) else 0
    purchase = await _record_purchase(
        db, user, kind="subscription", stripe_ref=_get(inv, "id"),
        stripe_payment_intent=_get(inv, "payment_intent"),
        description=(tier.name_fr if tier else "Abonnement") + (" (annuel)" if months == 12 else " (mensuel)"),
        amount=amount, currency=str(_get(inv, "currency", default="cad")).upper(), credits=credits,
    )
    if purchase is not None and credits:
        await economy.apply(db, user, credits, "sub_credits", ref=_get(inv, "id"),
                            note=f"{tier.name_fr} — {months} mois")


async def _refunded(db: AsyncSession, charge: dict) -> None:
    """Remboursement complet : achat marqué remboursé ; les crédits d'un pack sont retirés si possible."""
    if not _get(charge, "refunded"):
        return                                    # remboursement partiel : traité à la main
    pi = _get(charge, "payment_intent")
    purchase = (await db.execute(select(Purchase).where(Purchase.stripe_payment_intent == pi))).scalar_one_or_none() if pi else None
    if purchase is None or purchase.status == "refunded":
        return
    purchase.status = "refunded"
    user = await db.get(User, purchase.user_id)
    from app.audit import service as audit
    audit.record(db, "billing.refund", actor_id=purchase.user_id, target_type="purchase", target_id=purchase.id,
                 details={"description": purchase.description, "amount": purchase.amount, "currency": purchase.currency})
    if user and purchase.credits:
        take = min(purchase.credits, user.credits or 0)
        if take:
            await economy.apply(db, user, -take, "refund", ref=f"purchase-{purchase.id}",
                                note="Remboursement : " + purchase.description)


async def handle_event(db: AsyncSession, event: dict) -> bool:
    """Traite un événement vérifié. False s'il a déjà été traité."""
    event_id, kind = event["id"], event["type"]
    try:
        async with db.begin_nested():
            db.add(StripeEvent(id=event_id, type=kind))
            await db.flush()
    except IntegrityError:
        return False

    obj = _get(event, "data", "object", default={})
    if kind in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        if _get(obj, "mode") == "payment":
            await _credits_paid(db, obj)
        elif _get(obj, "mode") == "subscription" and _get(obj, "subscription"):
            user = await _user_for(db, obj)
            if user and not user.stripe_customer_id:
                user.stripe_customer_id = _get(obj, "customer")
            # Le niveau s'affiche sans attendre customer.subscription.created
            try:
                sub = await client().v1.subscriptions.retrieve_async(_get(obj, "subscription"))
                await sync_subscription(db, sub)
            except BillingError:
                raise
            except Exception as exc:
                logger.warning("Abonnement %s non relu : %s", _get(obj, "subscription"), exc)
    elif kind in ("customer.subscription.created", "customer.subscription.updated",
                  "customer.subscription.deleted", "customer.subscription.paused",
                  "customer.subscription.resumed"):
        await sync_subscription(db, obj)
    elif kind == "invoice.paid":
        await _invoice_paid(db, obj)
    elif kind == "charge.refunded":
        await _refunded(db, obj)
    return True


# ── Lecture pour le joueur ────────────────────────────────────────

def subscription_view(user: User) -> dict:
    expires = _aware(user.tier_expires_at)
    renews = (expires - GRACE) if (expires and user.tier_source == "stripe") else expires
    return {
        "tier_id": user.effective_tier_id(),
        "source": user.tier_source if user.effective_tier_id() else None,
        "status": user.stripe_status,
        "cancel_at_period_end": bool(user.stripe_cancel_at_period_end),
        "period_end": renews,
        "can_manage": bool(user.stripe_customer_id),
    }


# ── Confirmation au retour de Stripe ──────────────────────────────
# Le joueur revient de Checkout avec l'identifiant de sa session : on la relit
# chez Stripe (source de vérité) et on verse ce qui est dû, sans attendre le
# webhook. Même traitement, mêmes références que le webhook : rien n'est versé
# deux fois, quel que soit l'ordre d'arrivée.

SESSION_PREFIX = "cs_"


def _owned_by(user: User, obj: dict) -> bool:
    ids = {str(_get(obj, "metadata", "user_id") or ""), str(_get(obj, "client_reference_id") or "")}
    customer = _get(obj, "customer")
    if isinstance(customer, dict):
        customer = customer.get("id")
    return str(user.id) in ids or (bool(customer) and customer == user.stripe_customer_id)


async def _purchase_by_ref(db: AsyncSession, ref: Optional[str]) -> Optional[Purchase]:
    if not ref:
        return None
    return (await db.execute(select(Purchase).where(Purchase.stripe_ref == ref))).scalar_one_or_none()


async def _retrieve(kind: str, obj_or_id: Any, **params) -> Optional[dict]:
    """Objet Stripe : déjà développé (dict) ou relu à partir de son identifiant."""
    if not obj_or_id:
        return None
    if isinstance(obj_or_id, dict) or hasattr(obj_or_id, "keys"):
        return obj_or_id
    api = {"subscription": client().v1.subscriptions, "invoice": client().v1.invoices}[kind]
    return await api.retrieve_async(obj_or_id, params=params or None)


async def confirm_checkout(db: AsyncSession, user: User, session_id: str) -> dict:
    """
    État d'un paiement Checkout pour la page de retour :
      done        payé et versé (crédits, niveau)
      processing  payé ou en cours chez Stripe, pas encore versé (on réessaie)
      pending     paiement différé (virement…) : versé à la confirmation de la banque
      open        session non payée (le joueur est revenu sans payer)
      expired     session expirée
    """
    if not session_id.startswith(SESSION_PREFIX) or len(session_id) > 255:
        raise BillingError("Paiement introuvable.", 404)
    try:
        session = await client().v1.checkout.sessions.retrieve_async(
            session_id, params={"expand": ["subscription", "invoice"]})
    except BillingError:
        raise
    except Exception as exc:
        if getattr(exc, "http_status", None) == 404:
            raise BillingError("Paiement introuvable.", 404)
        logger.warning("Session %s illisible : %s", session_id, exc)
        raise BillingError("Stripe ne répond pas pour le moment. Nouvel essai dans un instant.", 502)
    if not _owned_by(user, session):
        raise BillingError("Paiement introuvable.", 404)

    mode = _get(session, "mode")
    kind = ("subscription" if mode == "subscription"
            else "donation" if _get(session, "metadata", "kind") == "donation" else "credits")
    out: dict[str, Any] = {"kind": kind,
                           "state": "processing", "purchase": None}
    status, paid = _get(session, "status"), _get(session, "payment_status")
    if status == "expired":
        out["state"] = "expired"
        return out
    if status == "open":
        out["state"] = "open"
        return out
    if paid not in ("paid", "no_payment_required"):
        out["state"] = "pending"
        return out

    if mode == "payment":
        await _credits_paid(db, session)
        purchase = await _purchase_by_ref(db, _get(session, "id"))
    else:
        sub = await _retrieve("subscription", _get(session, "subscription"))
        if sub:
            await sync_subscription(db, sub)
        inv = await _retrieve("invoice", _get(session, "invoice"))
        if inv and _get(inv, "status") == "paid":
            await _invoice_paid(db, inv)
        purchase = await _purchase_by_ref(db, _get(inv, "id"))
        if purchase is None and user.stripe_subscription_id and user.stripe_status in ACTIVE_STATUSES:
            out["state"] = "done"                 # niveau actif ; la facture suivra
    if purchase is not None:
        out["state"] = "done"
        out["purchase"] = purchase
    return out


# ── Rattrapage : relit chez Stripe tout ce qui concerne le joueur ─

async def sync_customer(db: AsyncSession, user: User) -> int:
    """Abonnement, factures payées et packs payés du client Stripe ; renvoie le nombre d'achats rattrapés."""
    if not user.stripe_customer_id:
        return 0
    c, cid = client(), user.stripe_customer_id
    before = await _purchase_count(db, user)

    subs = _get(await c.v1.subscriptions.list_async(params={"customer": cid, "status": "all", "limit": 10}),
                "data", default=[])
    if subs:
        current = next((x for x in subs if _get(x, "status") in ACTIVE_STATUSES), None) \
            or next((x for x in subs if _get(x, "id") == user.stripe_subscription_id), None) or subs[0]
        await sync_subscription(db, current)

    for inv in _get(await c.v1.invoices.list_async(params={"customer": cid, "status": "paid", "limit": 24}),
                    "data", default=[]):
        await _invoice_paid(db, inv)

    for sess in _get(await c.v1.checkout.sessions.list_async(params={"customer": cid, "status": "complete", "limit": 24}),
                     "data", default=[]):
        if _get(sess, "mode") == "payment":
            await _credits_paid(db, sess)

    recovered = await _purchase_count(db, user) - before
    if recovered:
        logger.warning("Joueur %d : %d achat(s) rattrapé(s) chez Stripe (webhook manqué ?)", user.id, recovered)
    return recovered


async def _purchase_count(db: AsyncSession, user: User) -> int:
    from sqlalchemy import func
    return (await db.execute(select(func.count()).select_from(Purchase).where(Purchase.user_id == user.id))).scalar_one()


# ── Reçu d'un achat (page Stripe) ─────────────────────────────────

async def receipt_url(purchase: Purchase) -> str:
    """Reçu ou facture Stripe d'un achat, lu à la demande (les liens Stripe expirent)."""
    c, ref = client(), purchase.stripe_ref
    url = None
    try:
        if ref.startswith("in_"):
            inv = await c.v1.invoices.retrieve_async(ref)
            url = _get(inv, "hosted_invoice_url") or _get(inv, "invoice_pdf")
        elif ref.startswith(SESSION_PREFIX):
            sess = await c.v1.checkout.sessions.retrieve_async(
                ref, params={"expand": ["invoice", "payment_intent.latest_charge"]})
            url = (_get(sess, "invoice", "hosted_invoice_url")
                   or _get(sess, "payment_intent", "latest_charge", "receipt_url"))
    except Exception as exc:
        logger.warning("Reçu de l'achat %d illisible : %s", purchase.id, exc)
        raise BillingError("Le reçu n'est pas disponible pour le moment.", 502)
    if not url:
        raise BillingError("Aucun reçu pour cet achat.", 404)
    return url


# ── Vérification des prix (dashboard admin) ──────────────────────

PRICE_SLOTS = {"month": "un prix récurrent mensuel", "year": "un prix récurrent annuel", "once": "un prix ponctuel (paiement unique)"}


async def check_price(price_id: str, slot: str) -> Optional[str]:
    """Problème du prix pour cet emplacement (month | year | once), ou None s'il convient."""
    try:
        price = await client().v1.prices.retrieve_async(price_id)
    except BillingError:
        raise
    except Exception:
        return (f"Le prix {price_id} est introuvable avec la clé Stripe en place "
                f"(mode {key_mode() or '?'}). Vérifiez l'identifiant et le mode test/réel.")
    if not _get(price, "active", default=True):
        return f"Le prix {price_id} est archivé dans Stripe."
    interval = _get(price, "recurring", "interval")
    count = int(_get(price, "recurring", "interval_count", default=1) or 1)
    actual = "once" if not interval else (interval if count == 1 else None)
    if actual != slot:
        what = {"month": "mensuel", "year": "annuel", "once": "ponctuel (paiement unique)"}.get(
            actual, f"facturé tous les {count} {interval}")
        hint = {"month": " Collez-le dans le champ « prix mensuel ».",
                "year": " Collez-le dans le champ « prix annuel ».",
                "once": " Un prix ponctuel sert aux packs de crédits."}.get(actual or "", "")
        if slot == "once":
            hint = " Un pack de crédits demande un prix ponctuel."
        return f"Le prix {price_id} est {what} ; ce champ attend {PRICE_SLOTS[slot]}.{hint}"
    return None


def key_mode() -> Optional[str]:
    key = get_settings().STRIPE_SECRET_KEY or ""
    if key.startswith(("sk_live_", "rk_live_")):
        return "live"
    if key.startswith(("sk_test_", "rk_test_")):
        return "test"
    return None


def webhook_secrets() -> list[str]:
    """Un ou plusieurs secrets (séparés par des virgules) : dashboard et Stripe CLI, par exemple."""
    return [x.strip() for x in (get_settings().STRIPE_WEBHOOK_SECRET or "").split(",") if x.strip()]


# ── Santé des paiements (dashboard admin) ─────────────────────────

WEBHOOK_PATH = "/api/v2/billing/webhook"
REQUIRED_EVENTS = (
    "checkout.session.completed", "checkout.session.async_payment_succeeded",
    "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
    "customer.subscription.paused", "customer.subscription.resumed",
    "invoice.paid", "charge.refunded",
)


def _check(key: str, level: str, title: str, detail: str = "") -> dict:
    return {"key": key, "level": level, "title": title, "detail": detail}


def _strip_scheme(url: str) -> str:
    return url.split("://", 1)[-1].rstrip("/").lower()


async def health(db: AsyncSession, api_base: str) -> dict:
    """Liste de vérifications (ok | warn | error) avec, pour chaque problème, quoi faire."""
    from sqlalchemy import func
    settings = get_settings()
    checks: list[dict] = []
    mode = key_mode()
    if not settings.STRIPE_SECRET_KEY:
        checks.append(_check("key", "error", "Clé Stripe absente",
                             "Ajoutez STRIPE_SECRET_KEY dans Railway : la boutique reste fermée sans elle."))
        return {"mode": None, "checks": checks, "webhook_url": api_base.rstrip("/") + WEBHOOK_PATH}
    checks.append(_check("key", "ok" if mode else "warn",
                         f"Clé Stripe en mode {'test' if mode == 'test' else 'réel' if mode == 'live' else 'inconnu'}",
                         "" if mode else "La clé ne commence ni par sk_test_ ni par sk_live_."))

    expected = api_base.rstrip("/") + WEBHOOK_PATH
    secrets = webhook_secrets()
    checks.append(_check("secret", "ok" if secrets else "error",
                         "Secret du webhook configuré" if secrets else "Secret du webhook absent",
                         "" if secrets else "Ajoutez STRIPE_WEBHOOK_SECRET (whsec_…) dans Railway : sans lui, Stripe ne peut "
                                            "pas prévenir l'application des renouvellements et des résiliations."))

    # Le webhook existe-t-il chez Stripe, au bon endroit, avec les bons événements ?
    try:
        endpoints = _get(await client().v1.webhook_endpoints.list_async(params={"limit": 100}), "data", default=[])
        mine = [e for e in endpoints if _strip_scheme(_get(e, "url", default="")) == _strip_scheme(expected)]
        if not mine:
            others = ", ".join(_get(e, "url", default="") for e in endpoints) or "aucun"
            checks.append(_check("endpoint", "error", "Aucun webhook Stripe ne pointe vers l'API",
                                 f"Dans Stripe (mode {'test' if mode == 'test' else 'réel'}) → Développeurs → Webhooks, "
                                 f"ajoutez l'adresse {expected}. Webhooks existants : {others}."))
        else:
            ep = mine[0]
            enabled = set(_get(ep, "enabled_events", default=[]))
            missing = [] if "*" in enabled else [e for e in REQUIRED_EVENTS if e not in enabled]
            if _get(ep, "status") != "enabled":
                checks.append(_check("endpoint", "error", "Webhook désactivé dans Stripe",
                                     "Réactivez-le dans Développeurs → Webhooks."))
            elif missing:
                checks.append(_check("endpoint", "error", "Événements manquants sur le webhook",
                                     "Ajoutez : " + ", ".join(missing) + "."))
            else:
                checks.append(_check("endpoint", "ok", "Webhook Stripe en place", expected))
    except BillingError:
        raise
    except Exception as exc:
        checks.append(_check("endpoint", "warn", "Webhooks Stripe non vérifiés",
                             f"La liste des webhooks n'a pas pu être lue ({exc.__class__.__name__}). "
                             f"Adresse attendue : {expected}"))

    # Stripe a-t-il déjà réussi à nous joindre ?
    last = (await db.execute(select(StripeEvent).order_by(StripeEvent.received_at.desc()).limit(1))).scalar_one_or_none()
    total = (await db.execute(select(func.count()).select_from(StripeEvent))).scalar_one()
    if last is None:
        checks.append(_check("events", "error" if secrets else "warn", "Aucun événement Stripe reçu",
                             "Après un paiement test, Stripe → Webhooks → l'adresse → « Tentatives » montre la réponse "
                             "de l'API : 400 = secret incorrect (whsec_ d'un autre webhook ou du mauvais mode), "
                             "404/405 = mauvaise adresse, 503 = secret absent."))
    else:
        when = _aware(last.received_at)
        checks.append(_check("events", "ok", f"{total} événement(s) Stripe reçu(s)",
                             f"Dernier : {last.type}, le {when:%Y-%m-%d à %H:%M} UTC."))

    # Les prix collés dans l'admin correspondent-ils à leur emplacement ?
    tiers = (await db.execute(select(SubscriptionTier).order_by(SubscriptionTier.sort_order))).scalars().all()
    packs = (await db.execute(select(CreditPack).where(CreditPack.active.is_(True)))).scalars().all()
    problems, count = [], 0
    for tier in tiers:
        for slot, pid in (("month", tier.stripe_price_monthly), ("year", tier.stripe_price_yearly)):
            if pid:
                count += 1
                issue = await check_price(pid, slot)
                if issue:
                    problems.append(f"{tier.name_fr} : {issue}")
    for pack in packs:
        count += 1
        issue = await check_price(pack.stripe_price_id, "once")
        if issue:
            problems.append(f"{pack.name_fr} : {issue}")
    if problems:
        checks.append(_check("prices", "error", f"{len(problems)} prix à corriger", "\n".join(problems)))
    elif count:
        checks.append(_check("prices", "ok", f"{count} prix vérifié(s)", "Montants et périodicités conformes."))
    else:
        checks.append(_check("prices", "warn", "Aucun prix configuré",
                             "Collez les identifiants price_… dans Abonnements et Packs de crédits."))

    site = settings.public_app_url
    if "localhost" in site or "127.0.0.1" in site:
        checks.append(_check("url", "warn" if mode == "test" else "error", "Adresse de retour locale",
                             f"Après le paiement, Stripe renverra le joueur vers {site}. "
                             "Renseignez PUBLIC_APP_URL (adresse du site) dans Railway."))
    else:
        checks.append(_check("url", "ok", "Adresse de retour après paiement", site))
    return {"mode": mode, "checks": checks, "webhook_url": expected}


# ── Remise au niveau gratuit (dashboard, mode test seulement) ─────

async def reset_all_to_free(db: AsyncSession, *, forget_customers: bool) -> dict:
    """
    Tous les comptes reviennent au niveau gratuit : niveaux payés et offerts retirés,
    abonnements Stripe de test résiliés tout de suite (sinon le prochain
    renouvellement de test rendrait le niveau). forget_customers efface aussi les
    clients Stripe de test, qui n'existent pas en mode réel.
    Refusé avec une clé réelle : de vrais abonnés seraient touchés.
    """
    if key_mode() != "test":
        raise BillingError("Réservé au mode test de Stripe : la clé actuelle n'est pas une clé de test.", 409)
    cond = [User.tier_id.is_not(None), User.stripe_subscription_id.is_not(None), User.tier_source.is_not(None)]
    if forget_customers:
        cond.append(User.stripe_customer_id.is_not(None))
    users = list((await db.execute(select(User).where(or_(*cond)))).scalars())
    out = {"accounts": 0, "tiers_removed": 0, "stripe_canceled": 0, "stripe_failed": 0, "customers_forgotten": 0}
    for user in users:
        if user.stripe_subscription_id and user.stripe_status in ACTIVE_STATUSES:
            try:
                await client().v1.subscriptions.cancel_async(user.stripe_subscription_id)
                out["stripe_canceled"] += 1
            except Exception as exc:              # déjà résilié, supprimé du tableau de bord Stripe…
                logger.warning("Abonnement de test %s non résilié : %s", user.stripe_subscription_id, exc)
                out["stripe_failed"] += 1
        if user.tier_id is not None:
            out["tiers_removed"] += 1
        user.tier_id = None
        user.tier_expires_at = None
        user.tier_source = None
        user.stripe_subscription_id = None
        user.stripe_status = None
        user.stripe_cancel_at_period_end = False
        if forget_customers and user.stripe_customer_id:
            user.stripe_customer_id = None
            out["customers_forgotten"] += 1
        out["accounts"] += 1
    await db.flush()
    return out
