# tests/test_word_check.py
#
# Vérificateur de mot (api/word_check.py) et sa route solo /game/check-word.
# La route multijoueur est testée dans tests/test_multiplayer.py.
#
import pytest

from api.models import Tile, letter_points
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


# ── Route solo ────────────────────────────────────────────────────

async def _solo_game(client, app, rack, language="fr"):
    r = await client.post("/game/start", params={"difficulty": "easy", "language": language},
                          json=["Alice", "HAL 9000 (IA)"])
    assert r.status_code == 200, r.text
    body = r.json()
    game = app.state.game_engine.get_game(body["game_id"])
    human = next(p for p in game.players if not p.is_ai)
    human.rack = [Tile(letter=l, score=letter_points(language).get(l, 0)) for l in rack]
    return body["game_id"], human.id, next(p for p in game.players if p.is_ai).id


@pytest.mark.anyio
async def test_solo_route_uses_the_server_rack(client, app):
    game_id, pid, _ = await _solo_game(client, app, "MAISO*E")
    r = await client.post(f"/game/check-word/{game_id}", params={"player_id": pid, "word": "maison"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["valid"] and body["formable"] and body["joker_letters"] == ["N"]
    assert body["language"] == "fr"


@pytest.mark.anyio
async def test_solo_route_is_unlimited(client, app):
    game_id, pid, _ = await _solo_game(client, app, "ABCDEFG")
    for _ in range(30):
        r = await client.post(f"/game/check-word/{game_id}", params={"player_id": pid, "word": "cafe"})
        assert r.status_code == 200
    # Aucun coup n'a été joué ni le tour changé
    game = app.state.game_engine.get_game(game_id)
    assert game.moves == []


@pytest.mark.anyio
async def test_solo_route_follows_the_game_language(client, app):
    game_id, pid, _ = await _solo_game(client, app, "HOUSEAB", language="en")
    r = await client.post(f"/game/check-word/{game_id}", params={"player_id": pid, "word": "house"})
    assert r.status_code == 200 and r.json()["valid"]
    r = await client.post(f"/game/check-word/{game_id}", params={"player_id": pid, "word": "maison"})
    assert r.status_code == 200 and not r.json()["valid"]


@pytest.mark.anyio
async def test_solo_route_refusals(client, app):
    game_id, pid, ai_id = await _solo_game(client, app, "ABCDEFG")
    url = f"/game/check-word/{game_id}"
    assert (await client.post(url, params={"player_id": ai_id, "word": "cafe"})).status_code == 404
    assert (await client.post(url, params={"player_id": pid, "word": "l'eau"})).status_code == 422
    assert (await client.post("/game/check-word/inconnue", params={"player_id": pid, "word": "cafe"})).status_code == 404
    game = app.state.game_engine.get_game(game_id)
    next(p for p in game.players if p.id == pid).rack = []
    assert (await client.post(url, params={"player_id": pid, "word": "cafe"})).status_code == 409
