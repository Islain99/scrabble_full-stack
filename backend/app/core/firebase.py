# app/core/firebase.py
import json
import logging
import os

import firebase_admin
from firebase_admin import credentials, auth as firebase_auth

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_initialized = False


def init_firebase() -> bool:
    """
    Initialise Firebase Admin SDK.
    Retourne True si initialisé, False si les credentials sont absents
    (permet de démarrer sans Firebase en dev local).
    """
    global _initialized
    if _initialized:
        return True

    settings = get_settings()

    try:
        # Émulateurs Firebase (tests de bout en bout, dev local) : aucun compte
        # de service. Le SDK Admin envoie Auth et la base temps réel vers les
        # émulateurs dès que FIREBASE_*_EMULATOR_HOST sont définis.
        if os.getenv("FIREBASE_AUTH_EMULATOR_HOST"):
            if settings.is_production:
                logger.error("FIREBASE_AUTH_EMULATOR_HOST est défini en production : ignoré.")
                return False
            project_id = os.getenv("FIREBASE_PROJECT_ID", "demo-verbatile")
            firebase_admin.initialize_app(options={
                "projectId": project_id,
                "databaseURL": os.getenv("FIREBASE_DATABASE_URL")
                or f"https://{project_id}-default-rtdb.firebaseio.com",
            })
            _initialized = True
            logger.info("Firebase Admin SDK branché sur les émulateurs (projet %s).", project_id)
            return True

        # Priorité 1 : JSON inline (Railway — variable d'env)
        if settings.FIREBASE_SERVICE_ACCOUNT_JSON:
            # strict=False : accepte les vrais sauts de ligne dans private_key
            # (quand un éditeur de variables remplace les \n par des retours à la ligne).
            cred_dict = json.loads(settings.FIREBASE_SERVICE_ACCOUNT_JSON, strict=False)
            cred = credentials.Certificate(cred_dict)

        # Priorité 2 : fichier local (développement)
        elif os.path.exists(settings.FIREBASE_SERVICE_ACCOUNT_PATH):
            cred = credentials.Certificate(settings.FIREBASE_SERVICE_ACCOUNT_PATH)

        else:
            logger.warning(
                "Firebase non configuré — les routes /auth/* seront inactives. "
                "Définissez FIREBASE_SERVICE_ACCOUNT_JSON dans Railway "
                "ou FIREBASE_SERVICE_ACCOUNT_PATH en local."
            )
            return False

        firebase_admin.initialize_app(cred, {
            "databaseURL": os.getenv("FIREBASE_DATABASE_URL")
        })
        _initialized = True
        logger.info("Firebase Admin SDK initialisé.")
        return True

    except Exception as exc:
        logger.error("Erreur Firebase : %s", exc)
        return False


def verify_firebase_token(id_token: str) -> dict:
    """Vérifie un token Firebase ID. Lève une exception si invalide."""
    if not _initialized:
        raise RuntimeError("Firebase non initialisé.")
    return firebase_auth.verify_id_token(id_token)


def is_firebase_ready() -> bool:
    return _initialized