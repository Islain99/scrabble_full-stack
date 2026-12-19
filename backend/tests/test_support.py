# tests/test_support.py
#
# Support technique : demande d'un joueur ou d'un invité, courriel à la boîte du
# support, fil de messages, réponse de l'admin (cloche + courriel), statuts, droits.
#
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import Depends

from app.admin.models import AdminAction
from app.auth.dependencies import get_current_user, get_current_user_optional
from app.core import mailer
from app.db import database as db
from app.db.database import get_db
from app.db.models import User
from app.support import router as support_router
from app.support import service as support_service
from app.support.models import SupportMessage, SupportTicket

pytestmark = pytest.mark.anyio

API = "/api/v2"
OLD = datetime.now(timezone.utc) - timedelta(days=10)


@pytest.fixture
async def sqlite_db():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine("sqlite+aiosqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    async with engine.begin() as conn:
        for model in (User, AdminAction, SupportTicket, SupportMessage):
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
                         created_at=OLD, **extra)
                session.add(u)
                out[name] = u
    return out


@pytest.fixture
def login(app):
    def _login(user):
        if user is None:
            app.dependency_overrides[get_current_user_optional] = lambda: None
            app.dependency_overrides.pop(get_current_user, None)
            return
        user_id = user.id

        async def current(session=Depends(get_db)):
            return await session.get(User, user_id)
        app.dependency_overrides[get_current_user] = current
        app.dependency_overrides[get_current_user_optional] = current
    yield _login
    app.dependency_overrides.pop(get_current_user, None)
    app.dependency_overrides.pop(get_current_user_optional, None)


@pytest.fixture
def outbox(monkeypatch):
    """Courriels et notifications capturés au lieu d'être envoyés."""
    sent, notes = [], []

    async def fake_send(to, subject, text, *, html=None, reply_to=None):
        sent.append({"to": [to] if isinstance(to, str) else list(to), "subject": subject, "text": text,
                     "reply_to": reply_to})
        return True

    async def fake_notify(uid, key, payload):
        notes.append((uid, key, payload))

    monkeypatch.setattr(mailer, "send_email", fake_send)
    monkeypatch.setattr(mailer, "transport", lambda: "resend")
    monkeypatch.setattr("app.notifications.service.notify", fake_notify)
    settings = support_service.get_settings()
    monkeypatch.setattr(settings, "SUPPORT_EMAIL", "support@verbatile.test")
    support_router._new_ticket_limiter._hits.clear()
    support_router._message_limiter._hits.clear()
    return {"mails": sent, "notes": notes}


TICKET = {"category": "bug", "subject": "Le plateau ne s'affiche pas",
          "message": "Depuis ce matin, le plateau reste blanc sur mon téléphone.", "lang": "fr"}


async def test_player_ticket_reaches_admin_and_email(client, login, users, outbox):
    login(users["alice"])
    r = await client.post(f"{API}/support/tickets", json=TICKET)
    assert r.status_code == 201, r.text
    created = r.json()
    assert created["has_account"] and created["email_sent"]
    tid = created["id"]

    # Courriel à la boîte du support, « Répondre à » = le joueur
    mail = outbox["mails"][-1]
    assert mail["to"] == ["support@verbatile.test"] and mail["reply_to"] == "alice@test.dev"
    assert f"#{tid}" in mail["subject"] and "plateau reste blanc" in mail["text"]

    mine = (await client.get(f"{API}/support/tickets")).json()
    assert [t["id"] for t in mine] == [tid] and mine[0]["status"] == "open"

    # Un autre joueur ne la voit pas
    login(users["bruno"])
    assert (await client.get(f"{API}/support/tickets/{tid}")).status_code == 404
    assert (await client.get(f"{API}/admin/support")).status_code == 403

    # L'admin la voit, non lue, puis la lit
    login(users["admin"])
    page = (await client.get(f"{API}/admin/support")).json()
    assert page["counts"] == {"open": 1, "answered": 0, "closed": 0, "unread": 1}
    assert page["items"][0]["user_name"] == "Alice" and page["mail_transport"] == "resend"
    detail = (await client.get(f"{API}/admin/support/{tid}")).json()
    assert detail["thread"][0]["body"].startswith("Depuis ce matin")
    assert (await client.get(f"{API}/admin/support/summary")).json()["unread"] == 0

    # Réponse : cloche + courriel au joueur, journal
    r = await client.post(f"{API}/admin/support/{tid}/reply", json={"body": "Merci ! Videz le cache puis réessayez."})
    assert r.status_code == 200, r.text
    assert r.json()["email_sent"] and r.json()["ticket"]["status"] == "answered"
    assert outbox["notes"][-1][:2] == ("uid-alice", f"sup-{tid}")
    assert outbox["mails"][-1]["to"] == ["alice@test.dev"] and "Videz le cache" in outbox["mails"][-1]["text"]
    actions = (await client.get(f"{API}/admin/actions")).json()
    assert actions[0]["action"] == "support.reply"

    # Le joueur voit la réponse signée « Verbatile », non lue puis lue
    login(users["alice"])
    assert (await client.get(f"{API}/support/tickets")).json()[0]["unread"] is True
    thread = (await client.get(f"{API}/support/tickets/{tid}")).json()
    assert thread["messages"][1]["from_staff"] and thread["messages"][1]["author_name"] == "Verbatile"
    assert (await client.get(f"{API}/support/tickets")).json()[0]["unread"] is False

    # Il relance : la demande se rouvre et la boîte du support est prévenue
    r = await client.post(f"{API}/support/tickets/{tid}/messages", json={"body": "Toujours pareil après le cache."})
    assert r.status_code == 200 and r.json()["status"] == "open"
    assert outbox["mails"][-1]["subject"].startswith("Re : [Support Verbatile")

    # Puis la marque comme résolue
    r = await client.post(f"{API}/support/tickets/{tid}/close")
    assert r.json()["status"] == "closed" and r.json()["closed_at"]


async def test_guest_ticket_needs_email_and_gets_receipt(client, login, users, outbox):
    login(None)
    r = await client.post(f"{API}/support/tickets", json=TICKET)
    assert r.status_code == 422
    r = await client.post(f"{API}/support/tickets", json={**TICKET, "email": "pas-une-adresse"})
    assert r.status_code == 422
    r = await client.post(f"{API}/support/tickets", json={**TICKET, "email": "invite@exemple.ca",
                                                          "name": "Invité", "lang": "en"})
    assert r.status_code == 201, r.text
    assert r.json()["has_account"] is False
    to = [m["to"] for m in outbox["mails"]]
    assert ["support@verbatile.test"] in to and ["invite@exemple.ca"] in to
    receipt = next(m for m in outbox["mails"] if m["to"] == ["invite@exemple.ca"])
    assert "We received your request" in receipt["subject"]

    # Réponse de l'admin : courriel seulement (pas de compte, pas de cloche)
    login(users["admin"])
    tid = r.json()["id"]
    r = await client.post(f"{API}/admin/support/{tid}/reply", json={"body": "Hello, it is fixed now.", "close": True})
    assert r.json()["ticket"]["status"] == "closed"
    assert outbox["notes"] == []
    assert outbox["mails"][-1]["to"] == ["invite@exemple.ca"] and "resolved" in outbox["mails"][-1]["text"]


async def test_admin_filters_status_and_validation(client, login, users, outbox):
    login(users["alice"])
    for i in range(3):
        r = await client.post(f"{API}/support/tickets", json={**TICKET, "subject": f"Problème numéro {i}"})
        assert r.status_code == 201
    assert (await client.post(f"{API}/support/tickets", json={**TICKET, "message": "court"})).status_code == 422
    assert (await client.post(f"{API}/support/tickets", json={**TICKET, "category": "x"})).status_code == 422

    login(users["admin"])
    page = (await client.get(f"{API}/admin/support", params={"q": "numéro 1"})).json()
    assert page["total"] == 1
    tid = page["items"][0]["id"]
    r = await client.patch(f"{API}/admin/support/{tid}", json={"status": "closed"})
    assert r.json()["status"] == "closed"
    assert (await client.get(f"{API}/admin/support", params={"status": "closed"})).json()["total"] == 1
    assert (await client.get(f"{API}/admin/support", params={"q": f"#{tid}"})).json()["total"] == 1
    assert (await client.get(f"{API}/admin/support/9999")).status_code == 404


async def test_rate_limit_on_new_tickets(client, login, users, outbox):
    login(users["bruno"])
    codes = [(await client.post(f"{API}/support/tickets", json=TICKET)).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5 and codes[5] == 429


async def test_mailer_without_transport_does_nothing(monkeypatch):
    settings = mailer.get_settings()
    monkeypatch.setattr(settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    assert mailer.transport() is None
    assert await mailer.send_email("x@y.zz", "Sujet", "Texte") is False
