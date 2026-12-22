# tests/test_billing.py — paiements Stripe (client Stripe simulé, webhooks signés)
import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app.appconfig.models import AppConfig
from app.auth.dependencies import get_current_user
from app.billing import router as billing_router
from app.billing import service
from app.billing.models import CreditPack, Purchase, StripeEvent
from app.core.config import get_settings
from app.db import database as db
from app.db.models import User
from app.economy.models import CreditTransaction, SubscriptionTier, UserUnlock

pytestmark = pytest.mark.anyio

API = "/api/v2/billing"
SECRET = "whsec_test"
NOW = int(time.time())


# ── Base SQLite et faux Stripe ────────────────────────────────────

@pytest.fixture
async def sessions():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine("sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    import app.main  # noqa: F401 — enregistre tous les modèles
    from app.db.database import Base
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    previous = db.AsyncSessionLocal
    db.AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
    async with db.AsyncSessionLocal() as s, s.begin():
        s.add_all([
            SubscriptionTier(id=1, slug="free", name_fr="Gratuit", name_en="Free", is_default=True),
            SubscriptionTier(id=2, slug="gold", name_fr="Or", name_en="Gold", badge="★",
                             stripe_price_monthly="price_gold_m", stripe_price_yearly="price_gold_y", monthly_credits=100),
            CreditPack(id=1, slug="p500", name_fr="500 crédits", name_en="500 credits", credits=500,
                       stripe_price_id="price_pack_500"),
            User(id=1, firebase_uid="u1", email="joueur@test.dev", display_name="Joueur", credits=10),
        ])
    try:
        yield db.AsyncSessionLocal
    finally:
        db.AsyncSessionLocal = previous
        await engine.dispose()


class _Recorder:
    def __init__(self, result):
        self.calls, self.result = [], result

    async def __call__(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return self.result(*args, **kwargs) if callable(self.result) else self.result


PRICES = {
    "price_gold_m": {"id": "price_gold_m", "unit_amount": 499, "currency": "cad", "active": True, "recurring": {"interval": "month"}},
    "price_gold_y": {"id": "price_gold_y", "unit_amount": 4999, "currency": "cad", "active": True, "recurring": {"interval": "year"}},
    "price_pack_500": {"id": "price_pack_500", "unit_amount": 299, "currency": "cad", "active": True, "recurring": None},
    "price_NouveauMensuel1": {"id": "price_NouveauMensuel1", "unit_amount": 599, "currency": "cad", "active": True,
                              "recurring": {"interval": "month"}},
    "price_Annuel12345": {"id": "price_Annuel12345", "unit_amount": 4999, "currency": "cad", "active": True,
                          "recurring": {"interval": "year"}},
    "price_Pack1200abc": {"id": "price_Pack1200abc", "unit_amount": 599, "currency": "cad", "active": True, "recurring": None},
}


def _subscription(status="active", price="price_gold_m", sub_id="sub_1", cancel=False):
    return {"id": sub_id, "object": "subscription", "status": status, "customer": "cus_1",
            "cancel_at_period_end": cancel, "metadata": {"user_id": "1"},
            "items": {"data": [{"price": {"id": price}, "current_period_end": NOW + 30 * 86400}]}}


@pytest.fixture
def fake_stripe(monkeypatch, sessions):
    fake = SimpleNamespace(v1=SimpleNamespace(
        prices=SimpleNamespace(retrieve_async=_Recorder(lambda pid: PRICES[pid])),
        customers=SimpleNamespace(create_async=_Recorder({"id": "cus_1"})),
        checkout=SimpleNamespace(sessions=SimpleNamespace(create_async=_Recorder({"url": "https://checkout.stripe.test/s"}))),
        billing_portal=SimpleNamespace(sessions=SimpleNamespace(create_async=_Recorder({"url": "https://billing.stripe.test/p"}))),
        subscriptions=SimpleNamespace(retrieve_async=_Recorder(lambda sid: _subscription(sub_id=sid)),
                                      cancel_async=_Recorder({"status": "canceled"})),
    ))
    settings = get_settings().model_copy(update={
        "STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_WEBHOOK_SECRET": SECRET, "PUBLIC_APP_URL": "https://jeu.test",
    })
    monkeypatch.setattr(service, "get_settings", lambda: settings)
    monkeypatch.setattr(service, "client", lambda: fake)
    service.clear_price_cache()
    return fake


@pytest.fixture
def logged_in(app, sessions):
    from fastapi import Depends
    from app.db.database import get_db

    async def current(session=Depends(get_db)):     # même session que la requête, comme en vrai
        return await session.get(User, 1)
    app.dependency_overrides[get_current_user] = current
    yield
    app.dependency_overrides.pop(get_current_user, None)


def _signed(event: dict) -> tuple[bytes, dict]:
    payload = json.dumps(event).encode()
    t = int(time.time())
    sig = hmac.new(SECRET.encode(), f"{t}.".encode() + payload, hashlib.sha256).hexdigest()
    return payload, {"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"}


async def _send(client, event_id: str, kind: str, obj: dict):
    payload, headers = _signed({"id": event_id, "type": kind, "data": {"object": obj}})
    return await client.post(f"{API}/webhook", content=payload, headers=headers)


async def _user(sessions):
    async with sessions() as s:
        return await s.get(User, 1)


# ── Offres ────────────────────────────────────────────────────────

async def test_offers_disabled_without_key(client, sessions):
    r = await client.get(f"{API}/offers")
    assert r.status_code == 200 and r.json()["enabled"] is False and r.json()["tiers"] == []


async def test_offers_list_tiers_and_packs_with_stripe_prices(client, fake_stripe):
    body = (await client.get(f"{API}/offers")).json()
    assert body["enabled"] is True and body["terms_version"] == service.TERMS_VERSION
    assert [t["id"] for t in body["tiers"]] == [2]                    # le niveau par défaut n'est pas vendu
    assert body["tiers"][0]["month"] == {"amount": 499, "currency": "CAD", "interval": "month"}
    assert body["tiers"][0]["year"]["amount"] == 4999
    assert body["packs"][0]["price"]["amount"] == 299


# ── Checkout ──────────────────────────────────────────────────────

async def test_checkout_requires_current_terms(client, fake_stripe, logged_in):
    r = await client.post(f"{API}/checkout", json={"kind": "credits", "pack_id": 1, "terms_version": "ancienne"})
    assert r.status_code == 409
    assert fake_stripe.v1.checkout.sessions.create_async.calls == []


async def test_checkout_subscription_creates_session(client, fake_stripe, logged_in, sessions):
    r = await client.post(f"{API}/checkout", json={"kind": "subscription", "tier_id": 2, "interval": "year",
                                                   "terms_version": service.TERMS_VERSION, "language": "fr"})
    assert r.status_code == 200 and r.json()["url"].startswith("https://checkout.stripe.test")
    params = fake_stripe.v1.checkout.sessions.create_async.calls[0][1]["params"]
    assert params["mode"] == "subscription" and params["line_items"] == [{"price": "price_gold_y", "quantity": 1}]
    assert params["customer"] == "cus_1" and params["locale"] == "fr-CA"
    assert params["success_url"] == "https://jeu.test/?checkout_session={CHECKOUT_SESSION_ID}#/shop?checkout=success"
    assert params["subscription_data"]["metadata"]["user_id"] == "1"
    user = await _user(sessions)
    assert user.stripe_customer_id == "cus_1" and user.terms_accepted_version == service.TERMS_VERSION


async def test_checkout_refuses_second_subscription(client, fake_stripe, logged_in, sessions):
    async with sessions() as s, s.begin():
        u = await s.get(User, 1)
        u.stripe_subscription_id, u.stripe_status = "sub_1", "active"
    r = await client.post(f"{API}/checkout", json={"kind": "subscription", "tier_id": 2,
                                                   "terms_version": service.TERMS_VERSION})
    assert r.status_code == 409


async def test_checkout_default_tier_not_for_sale(client, fake_stripe, logged_in):
    r = await client.post(f"{API}/checkout", json={"kind": "subscription", "tier_id": 1,
                                                   "terms_version": service.TERMS_VERSION})
    assert r.status_code == 404


async def test_portal_needs_a_customer(client, fake_stripe, logged_in, sessions):
    assert (await client.post(f"{API}/portal")).status_code == 404
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).stripe_customer_id = "cus_1"
    assert (await client.post(f"{API}/portal")).json()["url"].startswith("https://billing.stripe.test")


# ── Webhook ───────────────────────────────────────────────────────

async def test_webhook_rejects_bad_signature(client, fake_stripe):
    r = await client.post(f"{API}/webhook", content=b'{"id":"evt_x","type":"x"}',
                          headers={"stripe-signature": "t=1,v1=faux"})
    assert r.status_code == 400


async def test_credit_pack_paid_once(client, fake_stripe, sessions):
    session = {"id": "cs_1", "object": "checkout.session", "mode": "payment", "payment_status": "paid",
               "customer": "cus_1", "client_reference_id": "1", "metadata": {"user_id": "1", "pack_id": "1"},
               "amount_total": 299, "currency": "cad", "payment_intent": "pi_1"}
    assert (await _send(client, "evt_1", "checkout.session.completed", session)).status_code == 200
    assert (await _send(client, "evt_1", "checkout.session.completed", session)).status_code == 200   # rejoué
    assert (await _send(client, "evt_2", "checkout.session.completed", session)).status_code == 200   # autre id, même session
    user = await _user(sessions)
    assert user.credits == 510
    async with sessions() as s:
        assert (await s.execute(select(func.count()).select_from(Purchase))).scalar_one() == 1


async def test_unpaid_session_grants_nothing(client, fake_stripe, sessions):
    session = {"id": "cs_2", "mode": "payment", "payment_status": "unpaid", "metadata": {"user_id": "1", "pack_id": "1"}}
    await _send(client, "evt_3", "checkout.session.completed", session)
    assert (await _user(sessions)).credits == 10


async def test_subscription_lifecycle(client, fake_stripe, sessions):
    await _send(client, "evt_10", "customer.subscription.created", _subscription())
    user = await _user(sessions)
    assert user.effective_tier_id() == 2 and user.tier_source == "stripe" and user.stripe_status == "active"
    expires = user.tier_expires_at if user.tier_expires_at.tzinfo else user.tier_expires_at.replace(tzinfo=timezone.utc)
    assert expires > datetime.now(timezone.utc) + timedelta(days=30)        # période + délai de grâce

    await _send(client, "evt_11", "customer.subscription.updated", _subscription(cancel=True))
    assert (await _user(sessions)).stripe_cancel_at_period_end is True

    await _send(client, "evt_12", "customer.subscription.deleted", _subscription(status="canceled"))
    user = await _user(sessions)
    assert user.effective_tier_id() is None and user.tier_source is None and user.stripe_status == "canceled"


async def test_ended_subscription_keeps_admin_tier(client, fake_stripe, sessions):
    async with sessions() as s, s.begin():
        u = await s.get(User, 1)
        u.tier_id, u.tier_source = 2, "admin"
    await _send(client, "evt_20", "customer.subscription.deleted", _subscription(status="canceled", sub_id="sub_old"))
    assert (await _user(sessions)).effective_tier_id() == 2


async def test_invoice_paid_grants_monthly_credits(client, fake_stripe, sessions):
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).stripe_customer_id = "cus_1"
    yearly = {"id": "in_1", "customer": "cus_1", "amount_paid": 4999, "currency": "cad",
              "parent": {"subscription_details": {"subscription": "sub_1"}},
              "lines": {"data": [{"pricing": {"price_details": {"price": "price_gold_y"}}}]}}
    await _send(client, "evt_30", "invoice.paid", yearly)
    await _send(client, "evt_31", "invoice.paid", yearly)              # même facture : rien de plus
    assert (await _user(sessions)).credits == 10 + 100 * 12

    trial = {"id": "in_2", "customer": "cus_1", "amount_paid": 0, "subscription": "sub_1",
             "lines": {"data": [{"price": {"id": "price_gold_m"}}]}}
    await _send(client, "evt_32", "invoice.paid", trial)                # essai gratuit : pas de crédits
    assert (await _user(sessions)).credits == 1210


async def test_refund_takes_back_pack_credits(client, fake_stripe, sessions):
    session = {"id": "cs_9", "mode": "payment", "payment_status": "paid", "metadata": {"user_id": "1", "pack_id": "1"},
               "amount_total": 299, "currency": "cad", "payment_intent": "pi_9"}
    await _send(client, "evt_40", "checkout.session.completed", session)
    await _send(client, "evt_41", "charge.refunded", {"id": "ch_9", "payment_intent": "pi_9", "refunded": True})
    assert (await _user(sessions)).credits == 10
    async with sessions() as s:
        assert (await s.execute(select(Purchase.status))).scalar_one() == "refunded"


async def test_checkout_completed_subscription_syncs_tier(client, fake_stripe, sessions):
    session = {"id": "cs_s", "mode": "subscription", "subscription": "sub_1", "customer": "cus_1",
               "client_reference_id": "1", "metadata": {"user_id": "1"}}
    await _send(client, "evt_50", "checkout.session.completed", session)
    user = await _user(sessions)
    assert user.effective_tier_id() == 2 and user.stripe_customer_id == "cus_1"


async def test_billing_me(client, fake_stripe, logged_in, sessions):
    await _send(client, "evt_60", "customer.subscription.created", _subscription(cancel=True))
    body = (await client.get(f"{API}/me")).json()
    assert body["subscription"]["tier_id"] == 2 and body["subscription"]["source"] == "stripe"
    assert body["subscription"]["cancel_at_period_end"] is True


# ── Dashboard admin ───────────────────────────────────────────────

@pytest.fixture
async def as_admin(sessions, logged_in):
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).is_admin = True


async def test_admin_tier_prices_and_monthly_credits(client, fake_stripe, as_admin):
    r = await client.patch("/api/v2/admin/tiers/2", json={"stripe_price_monthly": "price_NouveauMensuel1", "monthly_credits": 250})
    assert r.status_code == 200, r.text
    gold = next(t for t in r.json() if t["id"] == 2)
    assert gold["stripe_price_monthly"] == "price_NouveauMensuel1" and gold["monthly_credits"] == 250
    r = await client.patch("/api/v2/admin/tiers/2", json={"stripe_price_yearly": ""})          # "" efface
    assert next(t for t in r.json() if t["id"] == 2)["stripe_price_yearly"] is None
    assert (await client.patch("/api/v2/admin/tiers/2", json={"stripe_price_monthly": "pas-un-prix"})).status_code == 422
    assert (await client.patch("/api/v2/admin/tiers/1", json={"stripe_price_monthly": "price_Defaut12345"})).status_code == 400


async def test_admin_cannot_override_paid_subscription(client, fake_stripe, as_admin):
    await _send(client, "evt_a1", "customer.subscription.created", _subscription())
    r = await client.put("/api/v2/admin/users/1/tier", json={"tier_id": None})
    assert r.status_code == 409
    assert (await client.delete("/api/v2/admin/tiers/2")).status_code == 409


async def test_admin_packs_crud_and_sales(client, fake_stripe, as_admin):
    r = await client.post("/api/v2/admin/packs", json={"slug": "p1200", "name_fr": "1200 crédits", "name_en": "1200 credits",
                                                       "credits": 1200, "stripe_price_id": "price_Pack1200abc"})
    assert r.status_code == 201, r.text
    assert [p["slug"] for p in r.json()["packs"]] == ["p500", "p1200"]
    session = {"id": "cs_a", "mode": "payment", "payment_status": "paid", "metadata": {"user_id": "1", "pack_id": "1"},
               "amount_total": 299, "currency": "cad", "payment_intent": "pi_a"}
    await _send(client, "evt_a2", "checkout.session.completed", session)
    page = (await client.get("/api/v2/admin/packs")).json()
    assert page["packs"][0]["sold"] == 1 and page["sales_30d"] == {"CAD": 299} and page["purchases_30d"] == 1
    new_id = page["packs"][1]["id"]
    r = await client.patch(f"/api/v2/admin/packs/{new_id}", json={"active": False})
    assert r.json()["packs"][1]["active"] is False
    r = await client.delete(f"/api/v2/admin/packs/{new_id}")
    assert [p["slug"] for p in r.json()["packs"]] == ["p500"]
    detail = (await client.get("/api/v2/admin/users/1")).json()
    assert detail["purchases"][0]["credits"] == 500


# ── Retour de Stripe : confirmation sans attendre le webhook ──────

def _session(mode="payment", status="complete", paid="paid", user_id="1", **extra):
    base = {"id": "cs_test_1", "object": "checkout.session", "mode": mode, "status": status, "payment_status": paid,
            "customer": "cus_1", "client_reference_id": user_id, "amount_total": 299, "currency": "cad",
            "payment_intent": "pi_1", "metadata": {"user_id": user_id, "pack_id": "1", "kind": "credits"}}
    return base | extra


def _invoice(inv_id="in_1", price="price_gold_m", amount=499, status="paid"):
    return {"id": inv_id, "object": "invoice", "status": status, "customer": "cus_1", "amount_paid": amount,
            "currency": "cad", "parent": {"subscription_details": {"subscription": "sub_1"}},
            "lines": {"data": [{"pricing": {"price_details": {"price": price}}}]}}


def _with_session(fake, session):
    fake.v1.checkout.sessions.retrieve_async = _Recorder(lambda sid, params=None: session)


async def _customer(sessions):
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).stripe_customer_id = "cus_1"


async def test_confirm_pack_pays_credits_once_even_with_webhook(client, fake_stripe, logged_in, sessions):
    await _customer(sessions)
    _with_session(fake_stripe, _session())
    r = await client.get(f"{API}/checkout/cs_test_1")
    body = r.json()
    assert r.status_code == 200 and body["state"] == "done" and body["kind"] == "credits"
    assert body["credits"] == 510 and body["purchase"]["credits"] == 500
    # Retour rejoué, puis webhook de la même session : rien de plus
    assert (await client.get(f"{API}/checkout/cs_test_1")).json()["credits"] == 510
    assert (await _send(client, "evt_x", "checkout.session.completed", _session())).status_code == 200
    assert (await _user(sessions)).credits == 510
    async with sessions() as s:
        assert (await s.execute(select(func.count()).select_from(Purchase))).scalar_one() == 1


async def test_confirm_subscription_activates_tier_and_monthly_credits(client, fake_stripe, logged_in, sessions):
    await _customer(sessions)
    _with_session(fake_stripe, _session(mode="subscription", subscription=_subscription(), invoice=_invoice(),
                                        metadata={"user_id": "1", "tier_id": "2", "kind": "subscription"}))
    body = (await client.get(f"{API}/checkout/cs_test_1")).json()
    assert body["state"] == "done" and body["kind"] == "subscription"
    assert body["subscription"]["tier_id"] == 2 and body["subscription"]["status"] == "active"
    assert body["credits"] == 110 and body["purchase"]["description"] == "Or (mensuel)"
    # La facture arrive ensuite par webhook : pas de double versement
    assert (await _send(client, "evt_inv", "invoice.paid", _invoice())).status_code == 200
    assert (await _user(sessions)).credits == 110


async def test_confirm_states_open_pending_expired(client, fake_stripe, logged_in, sessions):
    await _customer(sessions)
    for session, state in ((_session(status="open", paid="unpaid"), "open"),
                           (_session(paid="unpaid"), "pending"),
                           (_session(status="expired", paid="unpaid"), "expired")):
        _with_session(fake_stripe, session)
        assert (await client.get(f"{API}/checkout/cs_test_1")).json()["state"] == state
    assert (await _user(sessions)).credits == 10


async def test_confirm_refuses_someone_elses_session(client, fake_stripe, logged_in, sessions):
    _with_session(fake_stripe, _session(user_id="99", customer="cus_autre"))
    assert (await client.get(f"{API}/checkout/cs_test_1")).status_code == 404
    assert (await client.get(f"{API}/checkout/pas-une-session")).status_code == 404
    assert (await _user(sessions)).credits == 10


async def test_sync_recovers_missed_purchases(client, fake_stripe, logged_in, sessions):
    await _customer(sessions)
    billing_router._last_sync.clear()
    fake_stripe.v1.subscriptions.list_async = _Recorder({"data": [_subscription(status="canceled", sub_id="sub_0"),
                                                                  _subscription()]})
    fake_stripe.v1.invoices = SimpleNamespace(list_async=_Recorder({"data": [_invoice()]}))
    fake_stripe.v1.checkout.sessions.list_async = _Recorder({"data": [_session()]})
    body = (await client.post(f"{API}/sync")).json()
    assert body["recovered"] == 2 and body["credits"] == 10 + 500 + 100
    assert body["subscription"]["tier_id"] == 2
    assert (await client.post(f"{API}/sync")).status_code == 429             # trop tôt
    billing_router._last_sync.clear()
    assert (await client.post(f"{API}/sync")).json()["recovered"] == 0     # rien de plus


async def test_receipt_url_for_own_purchase_only(client, fake_stripe, logged_in, sessions):
    await _customer(sessions)
    _with_session(fake_stripe, _session())
    purchase_id = (await client.get(f"{API}/checkout/cs_test_1")).json()["purchase"]["id"]
    _with_session(fake_stripe, _session(invoice={"hosted_invoice_url": "https://invoice.stripe.test/i"}))
    r = await client.get(f"{API}/purchases/{purchase_id}/receipt")
    assert r.status_code == 200 and r.json()["url"] == "https://invoice.stripe.test/i"
    async with sessions() as s, s.begin():
        s.add(User(id=2, firebase_uid="u2", email="autre@test.dev", display_name="Autre"))
        s.add(Purchase(user_id=2, kind="credits", stripe_ref="cs_autre", amount=299, currency="CAD"))
    async with sessions() as s:
        other = (await s.execute(select(Purchase.id).where(Purchase.stripe_ref == "cs_autre"))).scalar_one()
    assert (await client.get(f"{API}/purchases/{other}/receipt")).status_code == 404


async def test_offers_put_prices_in_their_real_period(client, fake_stripe, sessions):
    async with sessions() as s, s.begin():          # prix collés à l'envers
        tier = await s.get(SubscriptionTier, 2)
        tier.stripe_price_monthly, tier.stripe_price_yearly = "price_gold_y", "price_gold_m"
    gold = (await client.get(f"{API}/offers")).json()["tiers"][0]
    assert gold["month"]["amount"] == 499 and gold["year"]["amount"] == 4999


async def test_admin_refuses_price_in_wrong_field(client, fake_stripe, as_admin):
    r = await client.patch("/api/v2/admin/tiers/2", json={"stripe_price_monthly": "price_Annuel12345"})
    assert r.status_code == 400 and "annuel" in r.json()["detail"]
    r = await client.post("/api/v2/admin/packs", json={"slug": "petit", "name_fr": "Petit", "name_en": "Small",
                                                       "credits": 100, "stripe_price_id": "price_NouveauMensuel1"})
    assert r.status_code == 400 and "ponctuel" in r.json()["detail"]


async def test_webhook_accepts_any_configured_secret(client, fake_stripe, monkeypatch):
    settings = get_settings().model_copy(update={
        "STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_WEBHOOK_SECRET": f"whsec_cli, {SECRET}"})
    monkeypatch.setattr(service, "get_settings", lambda: settings)
    assert (await _send(client, "evt_ok", "customer.subscription.created", _subscription())).status_code == 200
    monkeypatch.setattr(service, "get_settings", lambda: settings.model_copy(update={"STRIPE_WEBHOOK_SECRET": "whsec_autre"}))
    assert (await _send(client, "evt_ko", "customer.subscription.created", _subscription())).status_code == 400


async def test_admin_health_reports_problems(client, fake_stripe, as_admin):
    fake_stripe.v1.webhook_endpoints = SimpleNamespace(list_async=_Recorder({"data": [
        {"url": "https://ailleurs.test/webhook", "status": "enabled", "enabled_events": ["*"]}]}))
    body = (await client.get(f"{API}/admin/health")).json()
    levels = {c["key"]: c["level"] for c in body["checks"]}
    assert body["mode"] == "test" and body["webhook_url"] == "http://test/api/v2/billing/webhook"
    assert levels["endpoint"] == "error" and levels["events"] == "error" and levels["prices"] == "ok"
    fake_stripe.v1.webhook_endpoints = SimpleNamespace(list_async=_Recorder({"data": [
        {"url": "https://test/api/v2/billing/webhook/", "status": "enabled", "enabled_events": ["invoice.paid"]}]}))
    detail = next(c for c in (await client.get(f"{API}/admin/health")).json()["checks"] if c["key"] == "endpoint")
    assert detail["level"] == "error" and "checkout.session.completed" in detail["detail"]


# ── Monétisation : boutique fermée, dons, remise au niveau gratuit ─

async def _close_shop(client, **extra):
    r = await client.put(f"{API}/admin/monetization", json={"enabled": False, **extra})
    assert r.status_code == 200, r.text
    return r.json()


async def test_monetization_open_by_default(client, fake_stripe, as_admin):
    body = (await client.get(f"{API}/admin/monetization")).json()
    assert body["rules"]["enabled"] is True and body["custom"] is False and body["mode"] == "test"
    config = (await client.get("/api/v2/config")).json()
    assert config["monetization"]["enabled"] is True and config["monetization"]["donation"]["card"] is True


async def test_closed_shop_hides_offers_and_refuses_checkout(client, fake_stripe, as_admin, sessions):
    body = await _close_shop(client, donation_amounts=[500, 200], donation_url="https://ko-fi.com/verbatile")
    assert body["rules"]["donation_amounts"] == [200, 500]
    offers = (await client.get(f"{API}/offers")).json()
    assert offers["enabled"] is False and offers["monetization"] is False
    assert offers["tiers"] == [] and offers["packs"] == []
    r = await client.post(f"{API}/checkout", json={"kind": "credits", "pack_id": 1, "terms_version": service.TERMS_VERSION})
    assert r.status_code == 403
    assert fake_stripe.v1.checkout.sessions.create_async.calls == []
    config = (await client.get("/api/v2/config")).json()["monetization"]
    assert config["enabled"] is False and config["donation"]["url"] == "https://ko-fi.com/verbatile"
    async with sessions() as s:
        from app.admin.models import AdminAction
        actions = [a.action for a in (await s.execute(select(AdminAction))).scalars()]
    assert actions == ["config.monetization_off"]


async def test_monetization_rejects_bad_settings(client, fake_stripe, as_admin):
    assert (await client.put(f"{API}/admin/monetization", json={"donation_amounts": [50]})).status_code == 422
    assert (await client.put(f"{API}/admin/monetization", json={"donation_amounts": []})).status_code == 422
    assert (await client.put(f"{API}/admin/monetization", json={"donation_url": "http://x.test"})).status_code == 422


async def test_donation_only_when_shop_closed(client, fake_stripe, as_admin, sessions):
    assert (await client.post(f"{API}/donate", json={"amount": 500})).status_code == 409
    await _close_shop(client)
    assert (await client.post(f"{API}/donate", json={"amount": 50})).status_code == 422
    r = await client.post(f"{API}/donate", json={"amount": 750, "language": "en"})
    assert r.status_code == 200 and r.json()["url"].startswith("https://checkout.stripe.test")
    params = fake_stripe.v1.checkout.sessions.create_async.calls[0][1]["params"]
    assert params["mode"] == "payment" and params["submit_type"] == "donate"
    assert params["line_items"][0]["price_data"]["unit_amount"] == 750
    assert params["line_items"][0]["price_data"]["product_data"]["name"] == "Support Verbatile"
    assert params["metadata"]["kind"] == "donation"
    assert "#/donate?checkout=success" in params["success_url"]


async def test_paid_donation_recorded_without_credits(client, fake_stripe, as_admin, sessions):
    session = {"id": "cs_don", "object": "checkout.session", "mode": "payment", "payment_status": "paid",
               "customer": "cus_1", "metadata": {"user_id": "1", "kind": "donation"},
               "amount_total": 1000, "currency": "cad", "payment_intent": "pi_don"}
    assert (await _send(client, "evt_don", "checkout.session.completed", session)).status_code == 200
    assert (await _send(client, "evt_don2", "checkout.session.completed", session)).status_code == 200
    user = await _user(sessions)
    assert user.credits == 10
    async with sessions() as s:
        rows = list((await s.execute(select(Purchase))).scalars())
    assert [(p.kind, p.amount, p.credits) for p in rows] == [("donation", 1000, 0)]
    stats = (await client.get(f"{API}/admin/monetization")).json()["stats"]
    assert stats["donations"] == [{"currency": "CAD", "count": 1, "amount": 1000}]


async def test_confirm_donation_kind(client, fake_stripe, logged_in, sessions):
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).stripe_customer_id = "cus_1"
    session = {"id": "cs_test_don", "object": "checkout.session", "mode": "payment", "status": "complete",
               "payment_status": "paid", "customer": "cus_1", "metadata": {"user_id": "1", "kind": "donation"},
               "amount_total": 500, "currency": "cad", "payment_intent": "pi_d"}
    fake_stripe.v1.checkout.sessions.retrieve_async = _Recorder(lambda *a, **k: session)
    body = (await client.get(f"{API}/checkout/cs_test_don")).json()
    assert body["state"] == "done" and body["kind"] == "donation" and body["purchase"]["credits"] == 0


async def test_reset_tiers_in_test_mode(client, fake_stripe, as_admin, sessions):
    async with sessions() as s, s.begin():
        u = await s.get(User, 1)
        u.tier_id, u.tier_source, u.stripe_customer_id = 2, "stripe", "cus_1"
        u.stripe_subscription_id, u.stripe_status = "sub_1", "active"
        s.add(User(id=2, firebase_uid="u2", email="b@test.dev", display_name="B", tier_id=2, tier_source="admin"))
        s.add(User(id=3, firebase_uid="u3", email="c@test.dev", display_name="C"))
    assert (await client.post(f"{API}/admin/monetization/reset-tiers", json={"confirm": "oui"})).status_code == 422
    r = await client.post(f"{API}/admin/monetization/reset-tiers", json={"confirm": "gratuit"})
    assert r.status_code == 200, r.text
    assert r.json()["result"] == {"accounts": 2, "tiers_removed": 2, "stripe_canceled": 1, "stripe_failed": 0,
                                  "customers_forgotten": 1}
    assert fake_stripe.v1.subscriptions.cancel_async.calls[0][0] == ("sub_1",)
    async with sessions() as s:
        for uid in (1, 2):
            u = await s.get(User, uid)
            assert u.tier_id is None and u.tier_source is None and u.stripe_subscription_id is None
        assert (await s.get(User, 1)).stripe_customer_id is None
    assert r.json()["state"]["stats"]["with_tier"] == 0


async def test_reset_tiers_refused_with_live_key(client, fake_stripe, as_admin, monkeypatch):
    live = get_settings().model_copy(update={"STRIPE_SECRET_KEY": "sk_live_x"})
    monkeypatch.setattr(service, "get_settings", lambda: live)
    r = await client.post(f"{API}/admin/monetization/reset-tiers", json={"confirm": "GRATUIT"})
    assert r.status_code == 409
    assert fake_stripe.v1.subscriptions.cancel_async.calls == []


async def test_monetization_admin_only(client, fake_stripe, logged_in):
    assert (await client.get(f"{API}/admin/monetization")).status_code == 403
    assert (await client.put(f"{API}/admin/monetization", json={"enabled": False})).status_code == 403


async def test_donation_recreates_missing_stripe_customer(client, fake_stripe, as_admin, sessions):
    """Client Stripe d'un autre compte ou de l'autre mode : recréé, le don s'ouvre quand même."""
    import stripe
    async with sessions() as s, s.begin():
        (await s.get(User, 1)).stripe_customer_id = "cus_ancien"
    await _close_shop(client)

    def create(params):
        if params["customer"] == "cus_ancien":
            raise stripe.InvalidRequestError("No such customer: 'cus_ancien'", "customer", code="resource_missing")
        return {"url": "https://checkout.stripe.test/s"}
    fake_stripe.v1.checkout.sessions.create_async = _Recorder(create)
    r = await client.post(f"{API}/donate", json={"amount": 500})
    assert r.status_code == 200, r.text
    assert [c[1]["params"]["customer"] for c in fake_stripe.v1.checkout.sessions.create_async.calls] == ["cus_ancien", "cus_1"]
    assert (await _user(sessions)).stripe_customer_id == "cus_1"


async def test_donation_shows_stripe_error(client, fake_stripe, as_admin, sessions):
    import stripe
    await _close_shop(client)

    def create(params):
        raise stripe.InvalidRequestError("Invalid URL: success_url", "success_url")
    fake_stripe.v1.checkout.sessions.create_async = _Recorder(create)
    r = await client.post(f"{API}/donate", json={"amount": 500})
    assert r.status_code == 502
    assert "Invalid URL" in r.json()["detail"]
