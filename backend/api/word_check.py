# api/word_check.py
#
# Vérificateur de mot : le joueur teste un mot avant de le poser.
#
# Deux questions, une seule réponse :
#   1. le mot est-il dans le dictionnaire de la langue de la partie ?
#   2. peut-il être formé avec les pièces du chevalet (jokers compris) ?
#      Sinon, quelles lettres manquent (à trouver sur le plateau) ?
#
# Le chevalet est toujours celui que le serveur connaît : le client n'envoie
# que le mot.
#
# Chaque vérification coûte des crédits (EconomyRules.word_check_price, réglé
# dans le dashboard) : sans limite d'utilisation tant que le joueur peut payer.
# Prix à 0 ou économie désactivée : gratuit.
#
import secrets
import unicodedata
from collections import Counter
from typing import Dict, Iterable, List

from api.models import letter_points

MAX_WORD_LENGTH = 15            # une ligne du plateau
# Ligatures du français, que la décomposition Unicode ne sépare pas
_LIGATURES = {"Œ": "OE", "Æ": "AE", "ß": "SS"}


class WordCheckError(ValueError):
    """Saisie impossible à vérifier (vide, trop longue, caractères non admis)."""


def normalize_word(raw: str) -> str:
    """« Élève » → « ELEVE » : majuscules, sans accents ni espaces autour."""
    text = (raw or "").strip().upper()
    for lig, repl in _LIGATURES.items():
        text = text.replace(lig, repl)
    text = "".join(
        ch for ch in unicodedata.normalize("NFD", text)
        if unicodedata.category(ch) != "Mn"
    )
    if not text:
        raise WordCheckError("Saisissez un mot.")
    if not all("A" <= ch <= "Z" for ch in text):
        raise WordCheckError("Le mot ne doit contenir que des lettres.")
    if len(text) > MAX_WORD_LENGTH:
        raise WordCheckError(f"Le mot ne peut dépasser {MAX_WORD_LENGTH} lettres.")
    return text


def check_word(engine, raw_word: str, rack_letters: Iterable[str], language: str) -> Dict:
    """
    Résultat de la vérification. `rack_letters` : lettres du chevalet, « * » = joker.

    - valid        : mot du dictionnaire (2 lettres au moins)
    - formable     : toutes ses lettres sont dans le chevalet, jokers compris
    - joker_letters: lettres que les jokers devraient représenter
    - missing      : lettres absentes du chevalet, même avec les jokers
    - points       : valeur des pièces du chevalet utilisées (sans cases bonus)
    """
    word = normalize_word(raw_word)
    rack = [str(l).upper() for l in rack_letters]
    available = Counter(l for l in rack if l != "*")
    jokers = rack.count("*")
    values = letter_points(language)

    uncovered: List[str] = []
    points = 0
    for ch in word:
        if available[ch] > 0:
            available[ch] -= 1
            points += values.get(ch, 0)
        else:
            uncovered.append(ch)

    joker_letters = uncovered[:jokers]
    missing = uncovered[jokers:]
    return {
        "word": word,
        "language": language,
        "valid": len(word) >= 2 and engine.is_word_valid(word, language),
        "formable": not missing,
        "joker_letters": joker_letters,
        "missing": missing,
        "points": points,
        "rack": rack,
    }


async def pay_for_check(db, user, game_ref: str, word: str) -> int:
    """
    Débite le prix d'une vérification ; renvoie le montant payé (0 si gratuit).
    Solde insuffisant → economy.InsufficientCredits (rien n'est débité).
    """
    from app.economy import service as economy

    rules = await economy.get_rules(db)
    price = rules.word_check_price if rules.enabled else 0
    if price <= 0:
        return 0
    # Référence unique par vérification : le grand livre refuse les doublons
    await economy.apply(db, user, -price, "word_check",
                        ref=f"{game_ref}#{secrets.token_hex(4)}"[:80], note=word)
    return price
