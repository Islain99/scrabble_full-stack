# app/appconfig/features.py
#
# Pages du site réglées depuis le dashboard, gardées dans app_config (clé
# « features »). Sans document en base : valeurs d'origine.
#   dictionary_access  public     page Dictionnaires ouverte à tous (défaut)
#                      logged_in  réservée aux joueurs connectés
# La page lit une API publique (service lexical) : ce réglage décide seulement
# de l'affichage dans l'application, pas de l'accès à cette API.
from __future__ import annotations

import logging
from typing import Literal

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.appconfig import service as config_service

logger = logging.getLogger(__name__)

FEATURES_KEY = "features"


class FeatureRules(BaseModel):
    dictionary_access: Literal["public", "logged_in"] = "public"


def builtin_features() -> FeatureRules:
    return FeatureRules()


async def get_features(db: AsyncSession) -> FeatureRules:
    row = await config_service.get_row(db, FEATURES_KEY)
    if row is None:
        return builtin_features()
    try:
        return FeatureRules.model_validate(row.value)
    except Exception as exc:                  # document abîmé : page ouverte, comme à l'origine
        logger.error("Réglages des pages invalides en base : %s", exc)
        return builtin_features()


def public_view(rules: FeatureRules) -> dict:
    """Ce que reçoivent les clients (GET /config)."""
    return {"dictionaryPageAccess": rules.dictionary_access}
