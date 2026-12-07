# app/core/monitoring.py
#
# Suivi des erreurs avec Sentry. Inactif tant que SENTRY_DSN n'est pas défini
# (développement, tests, CI) : rien n'est envoyé et rien ne casse.
#
# Ce qui part chez Sentry : les exceptions non gérées et les erreurs 5xx, avec la
# pile d'appels, la route et l'identifiant interne du joueur. Jamais son e-mail,
# son pseudo, son jeton ni le corps des requêtes (voir _scrub).
#
import logging
import os

from app.core.config import get_settings

logger = logging.getLogger(__name__)

# En-têtes jamais envoyés, même masqués par Sentry
_SECRET_HEADERS = {"authorization", "cookie", "x-firebase-appcheck", "x-forwarded-for", "x-real-ip"}


def _release() -> str | None:
    """Version déployée : le commit fourni par Railway, sinon SENTRY_RELEASE."""
    sha = os.getenv("RAILWAY_GIT_COMMIT_SHA") or os.getenv("SENTRY_RELEASE")
    return f"scrabble-backend@{sha[:12]}" if sha else None


def _scrub(event: dict, _hint: dict) -> dict:
    request = event.get("request")
    if isinstance(request, dict):
        headers = request.get("headers")
        if isinstance(headers, dict):
            request["headers"] = {k: v for k, v in headers.items() if k.lower() not in _SECRET_HEADERS}
        request.pop("cookies", None)
        request.pop("data", None)
        # Les jetons passent parfois en paramètre d'URL (liens d'invitation, etc.)
        request.pop("query_string", None)
    user = event.get("user")
    if isinstance(user, dict):
        event["user"] = {"id": user["id"]} if "id" in user else {}
    return event


def init_monitoring() -> bool:
    """Démarre Sentry si SENTRY_DSN est défini. Renvoie True s'il est actif."""
    settings = get_settings()
    if not settings.SENTRY_DSN:
        return False
    try:
        import sentry_sdk
    except ImportError:  # dépendance absente : on continue sans suivi
        logger.warning("SENTRY_DSN défini mais sentry-sdk n'est pas installé.")
        return False

    from sentry_sdk.integrations.logging import LoggingIntegration

    rate = settings.SENTRY_TRACES_SAMPLE_RATE
    if rate is None:
        rate = 0.1 if settings.is_production else 1.0
    environment = settings.SENTRY_ENVIRONMENT or settings.APP_ENV

    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=environment,
        release=_release(),
        # Part des requêtes tracées (durée, requêtes SQL) : 10 % en production.
        traces_sample_rate=rate,
        # Les logs WARNING et plus accompagnent les erreurs ; les INFO (qui
        # peuvent contenir des pseudos ou des messages) restent sur Railway.
        integrations=[LoggingIntegration(level=logging.WARNING, event_level=logging.ERROR)],
        before_send=_scrub,
        _experiments={"agent_setup_complete": True},
    )
    logger.info("Sentry actif (env=%s, traces=%s)", environment, rate)
    return True


def identify(user_id: int | str | None) -> None:
    """Rattache les erreurs de la requête en cours au joueur (identifiant interne seulement)."""
    try:
        import sentry_sdk
    except ImportError:
        return
    if sentry_sdk.is_initialized():
        sentry_sdk.set_user({"id": str(user_id)} if user_id is not None else None)
