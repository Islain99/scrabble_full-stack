# tests/test_monitoring.py — suivi des erreurs (Sentry)
import httpx
import pytest
import sentry_sdk
from fastapi import Depends, FastAPI, HTTPException
from sentry_sdk.transport import Transport

from app.core import monitoring
from app.core.monitoring import _scrub, identify, init_monitoring


class _Memory(Transport):
    """Transport qui garde les événements en mémoire au lieu de les envoyer."""

    def __init__(self, options=None):
        super().__init__(options)
        self.events = []

    def capture_envelope(self, envelope):
        for item in envelope.items:
            if item.type == "event":
                self.events.append(item.payload.json)


def test_inactive_without_dsn():
    assert init_monitoring() is False
    assert not sentry_sdk.is_initialized()
    identify(42)  # sans Sentry : ne fait rien, ne plante pas


def test_scrub_removes_secrets_and_keeps_only_user_id():
    event = {
        "request": {
            "headers": {"Authorization": "Bearer abc", "Cookie": "s=1", "X-Forwarded-For": "1.2.3.4", "Accept": "json"},
            "cookies": {"s": "1"}, "data": {"password": "x"}, "query_string": "token=abc",
        },
        "user": {"id": "7", "email": "a@b.c", "ip_address": "1.2.3.4"},
    }
    out = _scrub(event, {})
    assert out["request"]["headers"] == {"Accept": "json"}
    assert not {"cookies", "data", "query_string"} & set(out["request"])
    assert out["user"] == {"id": "7"}


@pytest.mark.anyio
async def test_unhandled_error_is_reported_with_user_id_only():
    transport = _Memory()
    sentry_sdk.init(dsn="https://key@o0.ingest.sentry.io/0", transport=transport,
                    before_send=_scrub, traces_sample_rate=0.0)
    try:
        app = FastAPI()

        def user():
            identify(7)

        @app.get("/boom", dependencies=[Depends(user)])
        async def boom():
            raise RuntimeError("panne de test")

        @app.get("/missing")
        async def missing():
            raise HTTPException(404)

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
                                     base_url="http://t") as client:
            r = await client.get("/boom", headers={"Authorization": "Bearer secret"})
            assert r.status_code == 500
            assert (await client.get("/missing")).status_code == 404
        sentry_sdk.flush()
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.init()  # client inactif pour la suite des tests

    errors = [e for e in transport.events if e.get("exception")]
    assert len(errors) == 1                              # la 404 n'est pas remontée
    ev = errors[0]
    assert ev["exception"]["values"][-1]["value"] == "panne de test"
    assert ev.get("user") == {"id": "7"}
    assert "authorization" not in {k.lower() for k in ev.get("request", {}).get("headers", {})}


def test_release_uses_railway_commit(monkeypatch):
    monkeypatch.setenv("RAILWAY_GIT_COMMIT_SHA", "0123456789abcdef")
    assert monitoring._release() == "scrabble-backend@0123456789ab"
    monkeypatch.delenv("RAILWAY_GIT_COMMIT_SHA")
    monkeypatch.delenv("SENTRY_RELEASE", raising=False)
    assert monitoring._release() is None


def test_init_with_dsn_uses_environment_rates(monkeypatch):
    from app.core.config import get_settings
    settings = get_settings().model_copy(update={"SENTRY_DSN": "https://key@o0.ingest.sentry.io/0", "APP_ENV": "production"})
    monkeypatch.setattr(monitoring, "get_settings", lambda: settings)
    try:
        assert init_monitoring() is True
        options = sentry_sdk.get_client().options
        assert options["traces_sample_rate"] == 0.1
        assert options["environment"] == "production"
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.init()
