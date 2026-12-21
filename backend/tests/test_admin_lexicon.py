# tests/test_admin_lexicon.py
#
# Phase 7 : relais /admin/lexicon vers les routes /v1/admin du service lexical.
# Le service est remplacé par un transport httpx factice : aucun appel réseau.
import json

import httpx
import pytest

from app.admin import lexicon
from app.core.config import get_settings
from tests.test_admin_a4 import login, sqlite_db, users  # noqa: F401 — fixtures partagées

pytestmark = pytest.mark.anyio

API = "/api/v2"
KEY = "cle-de-test"


@pytest.fixture
def lexicon_service(monkeypatch):
    """Service lexical factice : note chaque requête reçue et répond selon le chemin."""
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        path = request.url.path
        if path == "/v1/admin/fr/lemmas/999":
            return httpx.Response(404, json={"detail": "Fiche introuvable."})
        if path == "/v1/admin/en/report":
            return httpx.Response(401, json={"detail": "Clé de service invalide."})
        body = json.loads(request.content) if request.content else None
        return httpx.Response(200, json={"path": path, "query": dict(request.url.params), "body": body})

    monkeypatch.setattr(lexicon, "_transport", httpx.MockTransport(handler))
    monkeypatch.setattr(get_settings(), "LEXICON_SERVICE_KEY", KEY)
    monkeypatch.setattr(get_settings(), "LEXICON_SERVICE_URL", "https://lexique.test/")
    return seen


async def test_reserved_to_admins(client, login, users, lexicon_service):  # noqa: F811
    login(users["bruno"])
    assert (await client.get(f"{API}/admin/lexicon/fr/report")).status_code == 403
    assert (await client.post(f"{API}/admin/lexicon/drafts/1/approve", json={})).status_code == 403
    assert lexicon_service == []


async def test_without_key_answers_503(client, login, users, monkeypatch):  # noqa: F811
    monkeypatch.setattr(get_settings(), "LEXICON_SERVICE_KEY", "")
    login(users["admin"])
    r = await client.get(f"{API}/admin/lexicon/fr/report")
    assert r.status_code == 503 and "LEXICON_SERVICE_KEY" in r.json()["detail"]


async def test_relays_with_service_key_and_admin_name(client, login, users, lexicon_service):  # noqa: F811
    login(users["admin"])
    r = await client.get(f"{API}/admin/lexicon/fr/orphans", params={"q": "zy", "page": 2})
    assert r.status_code == 200
    assert r.json() == {"path": "/v1/admin/fr/orphans", "query": {"q": "zy", "page": "2"}, "body": None}
    sent = lexicon_service[-1]
    assert sent.url.host == "lexique.test"
    assert sent.headers["x-service-key"] == KEY
    assert sent.headers["x-admin-user"] == users["admin"].email
    assert KEY not in r.text                          # la clé ne revient jamais au navigateur

    r = await client.post(f"{API}/admin/lexicon/drafts/7/approve", json={"definitions": ["Bière d'orge."]})
    assert r.json()["path"] == "/v1/admin/drafts/7/approve"
    assert r.json()["body"] == {"definitions": ["Bière d'orge."]}

    r = await client.post(f"{API}/admin/lexicon/en/drafts/generate", json={"limit": 5})
    assert r.json()["path"] == "/v1/admin/en/drafts/generate"

    r = await client.delete(f"{API}/admin/lexicon/fr/links", params={"form": "PARIS", "lemma_id": 3})
    assert r.json()["query"] == {"form": "PARIS", "lemma_id": "3"}


async def test_relays_errors(client, login, users, lexicon_service):  # noqa: F811
    login(users["admin"])
    r = await client.get(f"{API}/admin/lexicon/fr/lemmas/999")
    assert r.status_code == 404 and r.json()["detail"] == "Fiche introuvable."
    # Clé refusée par le service : erreur de configuration (502), pas une déconnexion de l'admin
    r = await client.get(f"{API}/admin/lexicon/en/report")
    assert r.status_code == 502 and "LEXICON_SERVICE_KEY" in r.json()["detail"]
    assert (await client.get(f"{API}/admin/lexicon/de/report")).status_code == 422
