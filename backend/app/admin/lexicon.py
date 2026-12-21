# app/admin/lexicon.py
#
# Phase 7 : administration des dictionnaires depuis le dashboard.
# Relais vers les routes /v1/admin du service lexical (verbatile-lexique) :
# le navigateur parle au backend du jeu, qui vérifie l'administrateur puis
# appelle le service avec la clé de service. La clé ne quitte jamais le serveur.
#
# Variables :
#   LEXICON_SERVICE_URL  adresse du service lexical (défaut : service en ligne)
#   LEXICON_SERVICE_KEY  même valeur que sur le service lexical ; vide = 503
from typing import Any, Literal, Optional

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from app.admin.deps import require_admin
from app.core.config import get_settings
from app.db.models import User

router = APIRouter(prefix="/admin/lexicon", tags=["Admin — dictionnaires"])

Lang = Literal["fr", "en"]
DEFAULT_TIMEOUT = 20.0
GENERATE_TIMEOUT = 120.0          # la rédaction IA de 10 brouillons peut prendre une minute

# Remplacé par un transport factice dans les tests
_transport: Optional[httpx.AsyncBaseTransport] = None


async def _relay(request: Request, admin: User, method: str, path: str, *,
                 json: Any = None, timeout: float = DEFAULT_TIMEOUT) -> JSONResponse:
    settings = get_settings()
    key = settings.LEXICON_SERVICE_KEY.strip()
    if not key:
        raise HTTPException(503, "Administration des dictionnaires indisponible : "
                                 "LEXICON_SERVICE_KEY n'est pas définie sur le backend.")
    base = (settings.LEXICON_SERVICE_URL or "").strip().rstrip("/")
    headers = {"X-Service-Key": key, "X-Admin-User": (admin.email or admin.display_name or "admin")[:120]}
    try:
        async with httpx.AsyncClient(base_url=base, timeout=timeout, transport=_transport) as client:
            r = await client.request(method, f"/v1/admin/{path}", params=list(request.query_params.multi_items()),
                                     json=json, headers=headers)
    except httpx.TimeoutException:
        raise HTTPException(504, "Le service lexical n'a pas répondu à temps.")
    except httpx.HTTPError:
        raise HTTPException(502, "Service lexical injoignable.")
    try:
        content = r.json()
    except ValueError:
        content = {"detail": "Réponse illisible du service lexical."}
    if r.status_code == 401:
        # Clé différente des deux côtés : problème de configuration, pas de l'administrateur
        return JSONResponse({"detail": "Le service lexical refuse la clé de service (LEXICON_SERVICE_KEY "
                                       "différente sur les deux services)."}, status_code=502)
    return JSONResponse(content, status_code=r.status_code)


# ── Lecture ────────────────────────────────────────────────────────────────

@router.get("/{lang}/report")
async def report(lang: Lang, request: Request, admin: User = Depends(require_admin)):
    return await _relay(request, admin, "GET", f"{lang}/report")


@router.get("/{lang}/orphans")
async def orphans(lang: Lang, request: Request, admin: User = Depends(require_admin)):
    return await _relay(request, admin, "GET", f"{lang}/orphans")


@router.get("/{lang}/lemmas")
async def find_lemmas(lang: Lang, request: Request, q: str = Query(..., min_length=1, max_length=32),
                      admin: User = Depends(require_admin)):
    return await _relay(request, admin, "GET", f"{lang}/lemmas")


@router.get("/{lang}/lemmas/{lemma_id}")
async def get_lemma(lang: Lang, lemma_id: int, request: Request, admin: User = Depends(require_admin)):
    return await _relay(request, admin, "GET", f"{lang}/lemmas/{lemma_id}")


@router.get("/{lang}/drafts")
async def list_drafts(lang: Lang, request: Request, admin: User = Depends(require_admin)):
    return await _relay(request, admin, "GET", f"{lang}/drafts")


# ── Écriture (journalisée côté service lexical, au nom de l'administrateur) ─

@router.put("/{lang}/lemmas/{lemma_id}")
async def update_lemma(lang: Lang, lemma_id: int, request: Request, body: dict = Body(...),
                       admin: User = Depends(require_admin)):
    return await _relay(request, admin, "PUT", f"{lang}/lemmas/{lemma_id}", json=body)


@router.post("/{lang}/lemmas")
async def create_lemma(lang: Lang, request: Request, body: dict = Body(...), admin: User = Depends(require_admin)):
    return await _relay(request, admin, "POST", f"{lang}/lemmas", json=body)


@router.post("/{lang}/links")
async def add_link(lang: Lang, request: Request, body: dict = Body(...), admin: User = Depends(require_admin)):
    return await _relay(request, admin, "POST", f"{lang}/links", json=body)


@router.delete("/{lang}/links")
async def delete_link(lang: Lang, request: Request, form: str = Query(...), lemma_id: int = Query(...),
                      admin: User = Depends(require_admin)):
    return await _relay(request, admin, "DELETE", f"{lang}/links")


@router.post("/{lang}/drafts/generate")
async def generate_drafts(lang: Lang, request: Request, body: dict = Body(default_factory=dict),
                          admin: User = Depends(require_admin)):
    return await _relay(request, admin, "POST", f"{lang}/drafts/generate", json=body, timeout=GENERATE_TIMEOUT)


@router.post("/drafts/{draft_id}/approve")
async def approve_draft(draft_id: int, request: Request, body: dict = Body(default_factory=dict),
                        admin: User = Depends(require_admin)):
    return await _relay(request, admin, "POST", f"drafts/{draft_id}/approve", json=body)


@router.post("/drafts/{draft_id}/reject")
async def reject_draft(draft_id: int, request: Request, body: dict = Body(default_factory=dict),
                       admin: User = Depends(require_admin)):
    return await _relay(request, admin, "POST", f"drafts/{draft_id}/reject", json=body)
