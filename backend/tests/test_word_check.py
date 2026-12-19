# tests/test_word_check.py
#
# Vérificateur de mot (api/word_check.py) : saisie et chevalet.
# Routes payantes : solo dans tests/test_economy.py, multijoueur dans tests/test_multiplayer.py.
#
import pytest

from api.models import letter_points
from api.word_check import WordCheckError, check_word, normalize_word


class _Dico:
    def __init__(self, words):
        self.words = {w.upper() for w in words}

    def is_word_valid(self, word, language="fr"):
        return word.upper() in self.words


DICO = _Dico({"MAISON", "ELEVE", "COEUR", "ZOO"})


# ── Normalisation de la saisie ────────────────────────────────────

def test_accents_and_case_are_ignored():
    assert normalize_word("  Élève ") == "ELEVE"
    assert normalize_word("cœur") == "COEUR"


@pytest.mark.parametrize("raw", ["", "   ", "porte-clé", "l'eau", "abc1", "A" * 16])
def test_bad_input_is_refused(raw):
    with pytest.raises(WordCheckError):
        normalize_word(raw)


# ── Pièces du chevalet ────────────────────────────────────────────

def test_word_formed_with_the_rack():
    r = check_word(DICO, "maison", list("MAISONX"), "fr")
    assert r["valid"] and r["formable"]
    assert r["missing"] == [] and r["joker_letters"] == []
    pts = letter_points("fr")
    assert r["points"] == sum(pts[c] for c in "MAISON")


def test_jokers_fill_the_gaps_and_score_zero():
    r = check_word(DICO, "maison", list("MAIS*N*"), "fr")
    assert r["formable"] and r["joker_letters"] == ["O"]
    r = check_word(DICO, "zoo", ["*", "*", "O"], "fr")
    assert r["formable"] and r["joker_letters"] == ["Z", "O"]
    assert r["points"] == letter_points("fr")["O"]


def test_a_letter_counts_only_once():
    r = check_word(DICO, "zoo", list("ZOABCDE"), "fr")
    assert not r["formable"] and r["missing"] == ["O"]


def test_missing_letters_are_listed_even_for_a_valid_word():
    r = check_word(DICO, "maison", list("MAIABCD"), "fr")
    assert r["valid"] and not r["formable"]
    assert r["missing"] == ["S", "O", "N"]


def test_unknown_word():
    r = check_word(DICO, "xyz", list("XYZABCD"), "fr")
    assert r["formable"] and not r["valid"]


def test_one_letter_is_never_a_word():
    r = check_word(_Dico({"A"}), "a", list("ABCDEFG"), "fr")
    assert not r["valid"]


def test_english_letter_values():
    r = check_word(_Dico({"ZOO"}), "zoo", list("ZOOABCD"), "en")
    assert r["points"] == letter_points("en")["Z"] + 2 * letter_points("en")["O"]
