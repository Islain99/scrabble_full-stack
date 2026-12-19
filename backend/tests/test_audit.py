# tests/test_audit.py
#
# Journal d'audit : actions des joueurs et du système, écrites après la requête,
# consultées par l'administrateur (onglet « Audit » du Journal).
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import Depends
from sqlalchemy import select

from app.admin.models import AdminAction
from app.appconfig.models import AppConfig
from app.audit import service as audit
from app.audit.models import AuditEvent
from app.auth import dependencies as auth_deps
from app.auth import router as auth_router
from app.auth.dependencies import get_current_user
from app.db import database as db
from app.db.database import get_db
from app.db.models import User
from app.economy.models import CreditTransaction, SubscriptionTier

pytestmark = pytest.mark.anyio

API = "/api/v2"
OLD = datetime.now(timezone.utc) - timedelta(days=10)
HEADERS = {"Authorization": "Bearer jeton-de-test", "X-Forwarded-For": "203.0.113.7, 10.0.0.1",
           "User-Agent": "TestNavigateur/1.0"}


@pytest.fixture
async def sqlite_db():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine("sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    async with engine.begin() as conn:
        for model in (SubscriptionTier, User, CreditTransaction, AppConfig, AdminAction, AuditEvent):
            await conn.run_sync(model.__table__.create)
    previous = db.AsyncSessionLocal
    db.AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
    try:
        yield db.AsyncSessionLocal
    finally:
        db.AsyncSessionLocal = previous
        await engine.dispose()


@pytest.fixture
async def users(sqlite_db):
    out = {}
    async with sqlite_db() as session:
        async with session.begin():
            for name, extra in {"admin": dict(is_admin=True), "alice": {}, "bruno": {}}.items():
                u = User(firebase_uid=f"uid-{name}", email=f"{name}@test.dev", display_name=name.capitalize(),
                         created_at=OLD, last_login_at=OLD, **extra)
                session.add(u)
                out[name] = u
    return out


@pytest.fixture
def login(app):
    def _login(user):
        user_id = user.id

        async def current(session=Depends(get_db)):
            return await session.get(User, user_id)
        app.dependency_overrides[get_current_user] = current
    yield _login
    app.dependency_overrides.pop(get_current_user, None)


async def _events(sessions):
    async with sessions() as s:
        return (await s.execute(select(AuditEvent).order_by(AuditEvent.id))).scalars().all()


async def test_profile_change_is_recorded_with_ip(client, login, users, sqlite_db):
    login(users["alice"])
    r = await client.patch(f"{API}/users/me", json={"display_name": "Alicia", "country": "CA"}, headers=HEADERS)
    assert r.status_code == 200, r.text
    [ev] = await _events(sqlite_db)
    assert ev.action == "account.profile" and ev.category == "account" and ev.actor_id == users["alice"].id
    assert ev.details == {"fields": ["country", "display_name"], "from": "Alice", "to": "Alicia"}
    assert ev.ip == "203.0.113.7" and ev.user_agent == "TestNavigateur/1.0"

    # Rien de changé → rien d'écrit
    await client.patch(f"{API}/users/me", json={"country": "CA"}, headers=HEADERS)
    assert len(await _events(sqlite_db)) == 1


async def test_failed_request_leaves_no_trace_unless_kept(sqlite_db, users):
    async with sqlite_db() as session:
        audit.record(session, "account.profile", actor_id=users["alice"].id)
        audit.record(session, "security.disabled_account", actor_id=users["bruno"].id, keep_on_error=True)
        await audit.flush_pending(session, committed=False)
    assert [e.action for e in await _events(sqlite_db)] == ["security.disabled_account"]


async def test_unknown_category_is_ignored(sqlite_db):
    async with sqlite_db() as session:
        audit.record(session, "nimporte.quoi")
        assert not session.info.get("audit_pending")


async def test_login_register_and_throttle(client, sqlite_db, monkeypatch):
    token = {"uid": "uid-marie", "email": "marie@test.dev", "firebase": {"sign_in_provider": "password"}}
    monkeypatch.setattr(auth_router, "verify_firebase_token", lambda _t: dict(token))
    auth_router._auth_limiter._timestamps.clear()
    await client.post(f"{API}/auth/register", headers=HEADERS, json={"display_name": "Marie"})
    await client.post(f"{API}/auth/login", headers=HEADERS)        # moins d'une heure : pas de ligne
    actions = [e.action for e in await _events(sqlite_db)]
    assert actions == ["account.register"]

    async with sqlite_db() as s:
        async with s.begin():
            u = (await s.execute(select(User))).scalar_one()
            u.last_login_at = datetime.now(timezone.utc) - timedelta(hours=2)
    await client.post(f"{API}/auth/login", headers=HEADERS)
    assert [e.action for e in await _events(sqlite_db)] == ["account.register", "account.login"]


async def test_disabled_account_attempt_is_kept(client, users, sqlite_db, monkeypatch):
    async with sqlite_db() as s:
        async with s.begin():
            (await s.get(User, users["bruno"].id)).is_active = False
    monkeypatch.setattr(auth_deps, "verify_firebase_token", lambda _t: {"uid": "uid-bruno"})
    auth_deps._blocked_audit.clear()
    for _ in range(2):
        r = await client.get(f"{API}/users/me", headers=HEADERS)
        assert r.status_code == 403
    [ev] = await _events(sqlite_db)                                   # une seule ligne (limitée)
    assert ev.action == "security.disabled_account" and ev.actor_id == users["bruno"].id


async def test_admin_lists_filters_and_summary(client, login, users, sqlite_db):
    async with sqlite_db() as session:
        audit.record(session, "account.login", actor_id=users["alice"].id)
        audit.record(session, "billing.purchase", actor_id=users["bruno"].id, target_type="purchase", target_id=3,
                     details={"amount": 499, "currency": "CAD"})
        audit.record(session, "chat.report", actor_id=users["bruno"].id, target_type="user",
                     target_id=users["alice"].id)
        await audit.flush_pending(session, committed=True)

    login(users["alice"])
    assert (await client.get(f"{API}/admin/audit")).status_code == 403

    login(users["admin"])
    rows = (await client.get(f"{API}/admin/audit")).json()
    assert [r["action"] for r in rows] == ["chat.report", "billing.purchase", "account.login"]
    assert rows[0]["actor_name"] == "Bruno" and rows[0]["target_name"] == "Alice"

    rows = (await client.get(f"{API}/admin/audit", params={"category": "billing"})).json()
    assert [r["action"] for r in rows] == ["billing.purchase"]
    # Joueur : ses actions et celles qui le visent
    rows = (await client.get(f"{API}/admin/audit", params={"user_id": users["alice"].id})).json()
    assert [r["action"] for r in rows] == ["chat.report", "account.login"]
    rows = (await client.get(f"{API}/admin/audit", params={"limit": 1, "before_id": rows[0]["id"]})).json()
    assert [r["action"] for r in rows] == ["billing.purchase"]
    assert (await client.get(f"{API}/admin/audit", params={"category": "inconnue"})).status_code == 422

    summary = (await client.get(f"{API}/admin/audit/summary")).json()
    assert summary["last_24h"]["billing"] == 1 and summary["last_24h"]["game"] == 0
    assert summary["retention_days"] == 180


async def test_retention_and_forget(sqlite_db, users):
    async with sqlite_db() as session:
        async with session.begin():
            session.add(AuditEvent(actor_id=users["alice"].id, category="account", action="account.login",
                                   ip="198.51.100.1", created_at=datetime.now(timezone.utc) - timedelta(days=200)))
            session.add(AuditEvent(actor_id=users["alice"].id, category="account", action="account.profile",
                                   ip="198.51.100.1", user_agent="X", created_at=datetime.now(timezone.utc)))
    assert await audit.cleanup() == 1

    async with sqlite_db() as session:
        async with session.begin():
            await audit.forget_user(session, users["alice"].id)
    [ev] = await _events(sqlite_db)
    assert ev.action == "account.profile" and ev.ip is None and ev.user_agent is None


async def test_audit_never_breaks_the_request(client, login, users, sqlite_db):
    async with sqlite_db() as s:
        async with s.begin():
            await s.run_sync(lambda sync: AuditEvent.__table__.drop(sync.connection()))
    login(users["alice"])
    r = await client.patch(f"{API}/users/me", json={"country": "FR"}, headers=HEADERS)
    assert r.status_code == 200
    async with sqlite_db() as s:
        assert (await s.get(User, users["alice"].id)).country == "FR"
