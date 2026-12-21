# tests/test_features.py
#
# Phase 5 : accès à la page Dictionnaires réglé depuis le dashboard
# (public par défaut, ou réservé aux joueurs connectés), lu par tous via /config.
import pytest

from app.admin.models import AdminAction
from tests.test_admin_a4 import login, sqlite_db, users  # noqa: F401 — fixtures partagées

pytestmark = pytest.mark.anyio

API = "/api/v2"


async def test_config_without_database_says_public(client):
    body = (await client.get(f"{API}/config")).json()
    assert body["features"] == {"dictionaryPageAccess": "public"}


async def test_admin_restricts_dictionary_then_resets(client, login, users, sqlite_db):  # noqa: F811
    login(users["admin"])
    body = (await client.get(f"{API}/admin/features")).json()
    assert body["rules"] == {"dictionary_access": "public"} and body["custom"] is False

    r = await client.put(f"{API}/admin/features", json={"dictionary_access": "logged_in", "note": "test"})
    assert r.status_code == 200
    assert r.json()["rules"]["dictionary_access"] == "logged_in" and r.json()["custom"] is True
    assert (await client.get(f"{API}/config")).json()["features"] == {"dictionaryPageAccess": "logged_in"}

    assert (await client.put(f"{API}/admin/features", json={"dictionary_access": "tout"})).status_code == 422

    r = await client.delete(f"{API}/admin/features")
    assert r.json()["rules"]["dictionary_access"] == "public" and r.json()["custom"] is False
    assert (await client.get(f"{API}/config")).json()["features"] == {"dictionaryPageAccess": "public"}

    from sqlalchemy import select
    async with sqlite_db() as session:
        actions = (await session.execute(select(AdminAction.action).order_by(AdminAction.id))).scalars().all()
    assert actions == ["config.features", "config.features_reset"]


async def test_features_reserved_to_admins(client, login, users):  # noqa: F811
    login(users["bruno"])
    assert (await client.get(f"{API}/admin/features")).status_code == 403
    assert (await client.put(f"{API}/admin/features", json={"dictionary_access": "public"})).status_code == 403
