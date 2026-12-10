# tests/test_auth_signup.py
#
# Inscription : le navigateur appelle /auth/login (changement d'état Firebase)
# et /auth/register presque en même temps. Trouvé par les tests de bout en bout :
# la seconde création du même compte provoquait une erreur 500, et le pseudo
# choisi pouvait être remplacé par le début de l'adresse e-mail.
import pytest
from sqlalchemy import func, select

from app.appconfig.models import AppConfig
from app.auth import router as auth_router
from app.db import database as db
from app.db.models import User
from app.economy.models import CreditTransaction, SubscriptionTier

pytestmark = pytest.mark.anyio

API = "/api/v2/auth"
HEADERS = {"Authorization": "Bearer jeton-de-test"}
TOKEN = {"uid": "uid-nouveau", "email": "marie.curie@test.dev", "firebase": {"sign_in_provider": "password"}}


@pytest.fixture
async def sqlite_db():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine("sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    async with engine.begin() as conn:
        for model in (SubscriptionTier, User, CreditTransaction, AppConfig):
            await conn.run_sync(model.__table__.create)
    previous = db.AsyncSessionLocal
    db.AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
    try:
        yield db.AsyncSessionLocal
    finally:
        db.AsyncSessionLocal = previous
        await engine.dispose()


@pytest.fixture(autouse=True)
def firebase_token(monkeypatch):
    monkeypatch.setattr(auth_router, "verify_firebase_token", lambda _token: dict(TOKEN))


async def _accounts(sessions):
    async with sessions() as s:
        users = (await s.execute(select(User))).scalars().all()
        signup = (await s.execute(select(func.count()).select_from(CreditTransaction)
                                  .where(CreditTransaction.kind == "signup"))).scalar_one()
    return users, signup


async def test_login_then_register_keeps_chosen_name(client, sqlite_db):
    r = await client.post(f"{API}/login", headers=HEADERS)
    assert r.status_code == 200 and r.json()["is_new_user"] is True
    assert r.json()["user"]["display_name"] == "marie.curie"          # pseudo par défaut

    r = await client.post(f"{API}/register", headers=HEADERS, json={"display_name": "Marie"})
    assert r.status_code == 201
    assert r.json()["is_new_user"] is False
    assert r.json()["user"]["display_name"] == "Marie"                 # le pseudo choisi l'emporte

    users, signup = await _accounts(sqlite_db)
    assert [u.display_name for u in users] == ["Marie"]
    assert signup == 1                                                 # bonus d'inscription versé une fois


async def test_register_then_login_does_not_rename(client, sqlite_db):
    await client.post(f"{API}/register", headers=HEADERS, json={"display_name": "Marie"})
    r = await client.post(f"{API}/login", headers=HEADERS)
    assert r.status_code == 200 and r.json()["user"]["display_name"] == "Marie"


async def test_register_never_renames_a_chosen_name(client, sqlite_db):
    await client.post(f"{API}/register", headers=HEADERS, json={"display_name": "Marie"})
    r = await client.post(f"{API}/register", headers=HEADERS, json={"display_name": "Autre"})
    assert r.json()["user"]["display_name"] == "Marie"


async def test_simultaneous_creation_returns_existing_account(client, sqlite_db, monkeypatch):
    """/login crée le compte entre les vérifications de /register et son insertion."""
    real_defaults = auth_router._apply_privacy_defaults

    async def race_then_defaults(session, user):
        async with sqlite_db() as other, other.begin():
            other.add(User(firebase_uid=TOKEN["uid"], email=TOKEN["email"], display_name="marie.curie"))
        await real_defaults(session, user)

    monkeypatch.setattr(auth_router, "_apply_privacy_defaults", race_then_defaults)
    r = await client.post(f"{API}/register", headers=HEADERS, json={"display_name": "Marie"})
    assert r.status_code == 201, r.text                    # avant : erreur 500
    assert r.json()["is_new_user"] is False
    assert r.json()["user"]["display_name"] == "Marie"

    users, _ = await _accounts(sqlite_db)
    assert [u.display_name for u in users] == ["Marie"]


async def test_email_taken_by_another_account_is_409(client, sqlite_db):
    async with sqlite_db() as s, s.begin():
        s.add(User(firebase_uid="uid-google", email=TOKEN["email"], display_name="Marie G"))
    r = await client.post(f"{API}/login", headers=HEADERS)
    assert r.status_code == 409
