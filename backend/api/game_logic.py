import random
import uuid
import time
from typing import List, Tuple, Optional, Set, Dict
from api.models import (
    GameState, Move, Player, Tile, POINTS_LETTRES, Board, GameStatus,
    DEFAULT_GAME_LANGUAGE, GAME_LANGUAGES, letter_points,
)
from copy import deepcopy

# ---------------------------------------------------------------------------
# Constantes du plateau
# ---------------------------------------------------------------------------

BONUS: Dict[Tuple[int, int], str] = {
    # Plateau Verbatile : disposition en « moulinet » (identique après un quart de
    # tour), propre au jeu. Aucune case bonus à la même position que le plateau
    # Scrabble. 8 TM, 17 DM (dont le centre), 12 TL, 24 DL.
    (0, 13): "TM", (1, 0): "TM", (2, 10): "TM", (4, 2): "TM",
    (10, 12): "TM", (12, 4): "TM", (13, 14): "TM", (14, 1): "TM",
    (0, 1): "DM", (1, 8): "DM", (1, 14): "DM", (2, 3): "DM",
    (3, 4): "DM", (3, 12): "DM", (4, 11): "DM", (6, 1): "DM",
    (8, 13): "DM", (10, 3): "DM", (11, 2): "DM",
    (11, 10): "DM", (12, 11): "DM", (13, 0): "DM", (13, 6): "DM",
    (14, 13): "DM",
    (1, 11): "TL", (2, 5): "TL", (3, 1): "TL", (5, 8): "TL",
    (5, 12): "TL", (6, 5): "TL", (8, 9): "TL", (9, 2): "TL",
    (9, 6): "TL", (11, 13): "TL", (12, 9): "TL", (13, 3): "TL",
    (0, 9): "DL", (1, 2): "DL", (1, 6): "DL", (2, 13): "DL",
    (3, 8): "DL", (4, 5): "DL", (5, 0): "DL", (5, 6): "DL",
    (5, 10): "DL", (6, 3): "DL", (6, 9): "DL", (6, 13): "DL",
    (8, 1): "DL", (8, 5): "DL", (8, 11): "DL", (9, 4): "DL",
    (9, 8): "DL", (9, 14): "DL", (10, 9): "DL", (11, 6): "DL",
    (12, 1): "DL", (13, 8): "DL", (13, 12): "DL", (14, 5): "DL",
    (7, 7): "DM",
}

SAC_LETTRES: List[str] = (
    ['A'] * 9 + ['B'] * 2 + ['C'] * 2 + ['D'] * 3 + ['E'] * 15 +
    ['F'] * 2 + ['G'] * 2 + ['H'] * 2 + ['I'] * 8 + ['J'] * 1 +
    ['K'] * 1 + ['L'] * 5 + ['M'] * 3 + ['N'] * 6 + ['O'] * 6 +
    ['P'] * 2 + ['Q'] * 1 + ['R'] * 6 + ['S'] * 6 + ['T'] * 6 +
    ['U'] * 6 + ['V'] * 2 + ['W'] * 1 + ['X'] * 1 + ['Y'] * 1 +
    ['Z'] * 1 + ['*'] * 2
)

# Sac anglais : 98 lettres + 2 jokers (édition nord-américaine)
SAC_LETTRES_EN: List[str] = (
    ['A'] * 9 + ['B'] * 2 + ['C'] * 2 + ['D'] * 4 + ['E'] * 12 +
    ['F'] * 2 + ['G'] * 3 + ['H'] * 2 + ['I'] * 9 + ['J'] * 1 +
    ['K'] * 1 + ['L'] * 4 + ['M'] * 2 + ['N'] * 6 + ['O'] * 8 +
    ['P'] * 2 + ['Q'] * 1 + ['R'] * 6 + ['S'] * 4 + ['T'] * 6 +
    ['U'] * 4 + ['V'] * 2 + ['W'] * 2 + ['X'] * 1 + ['Y'] * 2 +
    ['Z'] * 1 + ['*'] * 2
)

SACS_PAR_LANGUE: Dict[str, List[str]] = {"fr": SAC_LETTRES, "en": SAC_LETTRES_EN}

# ---------------------------------------------------------------------------
# Niveaux IA — 5 niveaux
# ---------------------------------------------------------------------------
class AIDifficulty:
    BEGINNER    = "beginner"   # Débutant : très faible, erreurs fréquentes
    EASY        = "easy"       # Facile   : mots courts, ignore bonus
    MEDIUM      = "medium"     # Moyen    : équilibré, prend certains bonus
    HARD_MINUS  = "hard_minus"   # Difficile : presque expert, mais ignore les bonus de mot (DM/TM)
    HARD        = "hard"       # Expert   : cherche le meilleur coup, tous les bonus

AI_CONFIG = {
    # ------------------------------------------------------------------
    # DÉBUTANT
    # Joue uniquement des mots de 2-3 lettres.
    # Ignore tous les bonus de plateau.
    # Introduit beaucoup d'erreurs volontaires (60 % de chance de rater).
    # Échange souvent ses lettres plutôt que de jouer.
    # Délai court (l'IA "ne réfléchit pas longtemps").
    # ------------------------------------------------------------------
    AIDifficulty.BEGINNER: {
        "max_word_length": 3,         # Mots très courts (2-3 lettres)
        "min_word_length": 2,
        "use_bonuses": False,          # Ignore tous les bonus (DL, TL, DM, TM)
        "mistake_chance": 0.60,        # 60 % de chance de rater son tour
        "prefer_short_words": True,    # Toujours préférer les mots les plus courts
        "swap_instead_of_pass": True,  # Échange souvent ses lettres
        "max_swap_tiles": 4,           # Échange jusqu'à 4 lettres à la fois
        "candidate_pool": 150,         # Peu de mots examinés
        "pick_strategy": "random",     # Choisit au hasard parmi les candidats
        "think_delay_ms": 600,
        "label": "Débutant",
        "emoji": "🐣",
        "description": "Joue des mots très courts et commet beaucoup d'erreurs.",
        "color_class": "from-gray-400 to-slate-500",
        "border_class": "border-gray-400",
        "badge_class": "bg-gray-100 text-gray-700",
    },
    # ------------------------------------------------------------------
    # FACILE
    # Joue des mots de 2-4 lettres.
    # Ignore les bonus de plateau.
    # Erreurs modérées (35 %).
    # ------------------------------------------------------------------
    AIDifficulty.EASY: {
        "max_word_length": 4,
        "min_word_length": 2,
        "use_bonuses": False,
        "mistake_chance": 0.35,
        "prefer_short_words": True,
        "swap_instead_of_pass": True,
        "max_swap_tiles": 3,
        "candidate_pool": 300,
        "pick_strategy": "worst_5",    # Choisit parmi les 5 moins bons coups
        "think_delay_ms": 1000,
        "label": "Facile",
        "emoji": "🟢",
        "description": "Joue des mots courts et ignore les cases bonus.",
        "color_class": "from-green-500 to-emerald-600",
        "border_class": "border-green-400",
        "badge_class": "bg-green-100 text-green-800",
    },
    # ------------------------------------------------------------------
    # MOYEN
    # Joue des mots de 2-7 lettres.
    # Exploite les bonus DL et DM (pas TL/TM).
    # Légères erreurs (15 %).
    # ------------------------------------------------------------------
    AIDifficulty.MEDIUM: {
        "max_word_length": 7,
        "min_word_length": 2,
        "use_bonuses": True,
        "bonus_filter": ["DL", "DM"],  # Seulement ces bonus sont pris en compte
        "mistake_chance": 0.15,
        "prefer_short_words": False,
        "swap_instead_of_pass": True,
        "max_swap_tiles": 2,
        "candidate_pool": 1000,
        "pick_strategy": "top_3",      # Choisit parmi les 3 meilleurs
        "think_delay_ms": 1600,
        "label": "Moyen",
        "emoji": "🟡",
        "description": "Équilibré : exploite certains bonus et joue des mots moyens.",
        "color_class": "from-yellow-500 to-amber-600",
        "border_class": "border-yellow-400",
        "badge_class": "bg-yellow-100 text-yellow-800",
    },
    # ------------------------------------------------------------------
    # DIFFICILE
    # Joue des mots jusqu'à 10 lettres.
    # Exploite tous les bonus (comme l'Expert).
    # Très peu d'erreurs (5 %).
    # Choisit parmi les 2 meilleurs coups (légère part d'aléa).
    # ------------------------------------------------------------------
    AIDifficulty.HARD_MINUS: {
        "max_word_length": 10,
        "min_word_length": 2,
        "use_bonuses":     True,
        "bonus_filter":    None,
        "mistake_chance":  0.05,
        "prefer_short_words": False,
        "swap_instead_of_pass": False,
        "max_swap_tiles":  1,
        "candidate_pool":  2500,
        "pick_strategy":   "top_2",
        "think_delay_ms":  2000,
        "label":           "Difficile",
        "emoji":           "🟠",
        "description":     "Joue des mots longs, exploite tous les bonus, très peu d'erreurs.",
        "color_class":     "from-orange-500 to-amber-600",
        "border_class":    "border-orange-400",
        "badge_class":     "bg-orange-100 text-orange-800",
    },
    # ------------------------------------------------------------------
    # EXPERT
    # Joue des mots de toute longueur.
    # Exploite tous les bonus.
    # Aucune erreur volontaire : cherche toujours le score maximum.
    # ------------------------------------------------------------------
    AIDifficulty.HARD: {
        "max_word_length": 15,
        "min_word_length": 2,
        "use_bonuses": True,
        "bonus_filter": None,          # Tous les bonus (DL, TL, DM, TM)
        "mistake_chance": 0.0,
        "prefer_short_words": False,
        "swap_instead_of_pass": False, # Préfère passer à échanger
        "max_swap_tiles": 1,
        "candidate_pool": 5000,
        "pick_strategy": "best",       # Toujours le meilleur coup
        "think_delay_ms": 2400,
        "label": "Expert",
        "emoji": "🔴",
        "description": "Analyse toutes les options et maximise chaque score.",
        "color_class": "from-red-500 to-rose-600",
        "border_class": "border-red-400",
        "badge_class": "bg-red-100 text-red-800",
    },
}

# Valeur heuristique de chaque lettre conservée en main.
# Positif = bonne lettre à garder, négatif = lettre encombrante.
LEAVE_VALUES: dict = {
    # Lettres très flexibles / fréquentes
    "S": 3.5,   # Permet de pluraliser ou suffixer facilement
    "E": 2.0,   # Lettre la plus fréquente, très combinable
    "R": 1.8,
    "N": 1.5,
    "I": 1.4,
    "A": 1.3,
    "T": 1.2,
    "L": 1.1,
    "O": 1.0,
    "U": 0.8,
    # Lettres communes mais moins polyvalentes
    "M": 0.5,
    "D": 0.4,
    "C": 0.3,
    "P": 0.2,
    "F": 0.1,
    "B": 0.0,
    "G": 0.0,
    "H": -0.2,
    # Lettres difficiles à placer
    "V": -0.3,
    "J": -0.8,
    "Q": -1.5,
    "K": -1.0,
    "W": -1.2,
    "X": -0.5,   # X vaut 10 pts mais est difficile à caser
    "Y": -0.4,
    "Z": -0.6,
    # Joker : extrêmement précieux à conserver
    "*": 8.0,
}
 
# Poids de la valeur du leave selon le niveau de difficulté.
# 0.0 = l'IA ignore complètement le leave (niveaux bas)
# 1.0 = l'IA pondère autant le score immédiat que le leave
LEAVE_WEIGHT_BY_DIFFICULTY: dict = {
    "beginner":   0.0,
    "easy":       0.0,
    "medium":     0.2,
    "hard_minus": 0.3,
    "hard":       0.4,
}

# ---------------------------------------------------------------------------
# Moteur de jeu
# ---------------------------------------------------------------------------

class GameEngine:
   
    def __init__(
        self,
        dictionary_path: str = "dictionnaire.txt",
        extra_dictionaries: Optional[Dict[str, str]] = None,
    ):
        # Dictionnaire français (langue par défaut) ; valid_words reste son alias
        self.valid_words: Set[str] = self._load_dictionary(dictionary_path)
        # Un dictionnaire par langue de jeu ; extra_dictionaries = {"en": chemin, …}
        self.dictionaries: Dict[str, Set[str]] = {DEFAULT_GAME_LANGUAGE: self.valid_words}
        for lang, path in (extra_dictionaries or {}).items():
            if lang in GAME_LANGUAGES and lang != DEFAULT_GAME_LANGUAGE:
                self.dictionaries[lang] = self._load_dictionary(path)
        self.active_games: Dict[str, GameState] = {}
        self.game_difficulty: Dict[str, str] = {}
        # Dernier coup de l'IA par partie, sous forme structurée (lu une fois
        # par la route /game/ai/play pour que le client l'affiche dans sa langue)
        self.last_ai_move: Dict[str, dict] = {}
 
        # ── Cache rack ──────────────────────────────────────────
        # Clé : (rack_letters_tuple_triée, min_len, max_len)
        # Valeur : liste de mots filtrés
        # Invalidé dès que le rack change (clé différente).
        self._rack_word_cache: Dict[tuple, List[str]] = {}
 
        # Alphabet utilisé pour les cross-checks
        self._ALPHABET: str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

    # ------------------------------------------------------------------
    # Utilitaires de base
    # ------------------------------------------------------------------

    def get_game(self, game_id: str) -> Optional[GameState]:
        return self.active_games.get(game_id)

    def get_difficulty(self, game_id: str) -> str:
        return self.game_difficulty.get(game_id, AIDifficulty.MEDIUM)

    def restore_game(self, game: GameState, difficulty: str) -> None:
        """Remet en mémoire une partie rechargée depuis la base (app/solo/store.py)."""
        self.active_games[game.game_id] = game
        self.game_difficulty[game.game_id] = difficulty if difficulty in AI_CONFIG else AIDifficulty.MEDIUM

    def forget_game(self, game_id: str) -> None:
        """Retire une partie de la mémoire (terminée, ou inactive et déjà sauvegardée)."""
        self.active_games.pop(game_id, None)
        self.game_difficulty.pop(game_id, None)
        self.last_ai_move.pop(game_id, None)

    def _load_dictionary(self, path: str) -> Set[str]:
        try:
            with open(path, 'r', encoding='utf-8') as f:
                return {line.strip().upper() for line in f}
        except FileNotFoundError:
            print(f"Erreur: dictionnaire introuvable à {path}.")
            return set()

    def supports_language(self, language: str) -> bool:
        """Vrai si la langue est connue et que son dictionnaire est chargé."""
        return language in GAME_LANGUAGES and bool(self.dictionaries.get(language))

    def words_for(self, language: str = DEFAULT_GAME_LANGUAGE) -> Set[str]:
        return self.dictionaries.get(language) or set()

    def is_word_valid(self, word: str, language: str = DEFAULT_GAME_LANGUAGE) -> bool:
        return word.upper() in self.words_for(language)

    def _draw_tiles(self, current_game: GameState, count: int) -> List[Tile]:
        drawn: List[str] = random.sample(
            current_game.remaining_tiles,
            min(count, len(current_game.remaining_tiles))
        )
        for letter in drawn:
            current_game.remaining_tiles.remove(letter)
        points = letter_points(current_game.language)
        return [Tile(letter=l, score=points.get(l, 0)) for l in drawn]

    # ------------------------------------------------------------------
    # Initialisation d'une partie
    # ------------------------------------------------------------------

    def start_new_game(
        self,
        player_names: List[str],
        difficulty: str = AIDifficulty.MEDIUM,
        language: str = DEFAULT_GAME_LANGUAGE,
    ) -> GameState:
        if language not in GAME_LANGUAGES:
            language = DEFAULT_GAME_LANGUAGE
        points = letter_points(language)
        initial_sac = list(SACS_PAR_LANGUE[language])
        random.shuffle(initial_sac)
        game_id = str(uuid.uuid4())

        players = []
        for i, name in enumerate(player_names):
            is_ai_player = "(IA)" in name.upper()
            player = Player(id=i, name=name, rack=[], is_ai=is_ai_player)
            drawn_letters = random.sample(initial_sac, 7)
            player.rack = [Tile(letter=l, score=points.get(l, 0)) for l in drawn_letters]
            for tile_letter in drawn_letters:
                initial_sac.remove(tile_letter)
            players.append(player)

        new_game = GameState(
            game_id=game_id,
            board=Board(),
            players=players,
            current_player_index=0,
            remaining_tiles=initial_sac,
            language=language,
        )

        self.active_games[game_id] = new_game
        self.game_difficulty[game_id] = difficulty if difficulty in AI_CONFIG else AIDifficulty.MEDIUM
        return new_game

    # ------------------------------------------------------------------
    # Calcul du score
    # ------------------------------------------------------------------

    def _calculate_score(
        self,
        tiles_placement: List[Tuple[int, int, Tile]],
        temp_board: Board,
        use_bonuses: bool = True,
        bonus_filter: Optional[List[str]] = None,
    ) -> int:
        """
        Calcule le score total du coup selon les règles officielles :
          - chaque mot formé compte TOUTES ses lettres, y compris celles
            déjà présentes sur le plateau ;
          - les bonus de case (DL/TL/DM/TM) ne s'appliquent qu'aux cases
            posées pendant ce coup ;
          - +50 points si les 7 tuiles du chevalet sont posées (scrabble).

        `temp_board` est le plateau AVEC les nouvelles tuiles posées.
        - use_bonuses=False  -> aucun bonus (IA Débutant/Facile)
        - bonus_filter=[...] -> seuls ces types de bonus comptent (IA Moyen)
        - bonus_filter=None  -> tous les bonus
        """
        new_cells = {(r, c) for r, c, _ in tiles_placement}
        total_score = 0

        for cells in self._get_formed_word_cells(list(new_cells), temp_board):
            word_score = 0
            word_multiplier = 1

            for r, c in cells:
                letter_score = temp_board.grid[r][c].score

                if use_bonuses and (r, c) in new_cells:
                    bonus = BONUS.get((r, c))
                    if bonus_filter is not None and bonus not in bonus_filter:
                        bonus = None
                    if bonus == "DL":
                        letter_score *= 2
                    elif bonus == "TL":
                        letter_score *= 3
                    elif bonus == "DM":
                        word_multiplier *= 2
                    elif bonus == "TM":
                        word_multiplier *= 3

                word_score += letter_score

            total_score += word_score * word_multiplier

        if len(tiles_placement) == 7:
            total_score += 50

        return total_score

    # ------------------------------------------------------------------
    # Détection des mots formés
    # ------------------------------------------------------------------

    @staticmethod
    def _get_formed_word_cells(
        positions: List[Tuple[int, int]],
        temp_board: Board,
    ) -> List[List[Tuple[int, int]]]:
        """
        Retourne la liste des mots formés par le coup, chacun sous forme de
        liste de cases (dans l'ordre de lecture). Un mot = au moins 2 lettres.
        - le mot principal, dans l'axe des tuiles posées ;
        - un mot perpendiculaire par tuile posée, s'il existe.
        Avec une seule tuile, les deux axes sont examinés.
        Les mots sont dédoublonnés par position, pas par texte : deux mots
        identiques à des endroits différents comptent tous les deux.
        """
        if not positions:
            return []
        rows = {r for r, _ in positions}
        cols = {c for _, c in positions}
        if len(rows) > 1 and len(cols) > 1:
            return []

        def span(r: int, c: int, dr: int, dc: int) -> List[Tuple[int, int]]:
            while 0 <= r - dr < 15 and 0 <= c - dc < 15 and temp_board.grid[r - dr][c - dc] is not None:
                r, c = r - dr, c - dc
            cells: List[Tuple[int, int]] = []
            while 0 <= r < 15 and 0 <= c < 15 and temp_board.grid[r][c] is not None:
                cells.append((r, c))
                r, c = r + dr, c + dc
            return cells

        r0, c0 = positions[0]
        candidates: List[List[Tuple[int, int]]] = []
        if len(rows) == 1:
            candidates.append(span(r0, c0, 0, 1))      # axe horizontal
        if len(cols) == 1:
            candidates.append(span(r0, c0, 1, 0))      # axe vertical
        if len(positions) > 1:
            dr, dc = (1, 0) if len(rows) == 1 else (0, 1)
            for r, c in positions:
                candidates.append(span(r, c, dr, dc))

        words: List[List[Tuple[int, int]]] = []
        seen: Set[Tuple[Tuple[int, int], ...]] = set()
        for cells in candidates:
            key = tuple(cells)
            if len(cells) > 1 and key not in seen:
                seen.add(key)
                words.append(cells)
        return words

    def _get_formed_words(self, placements: List[Tuple[int, int, str]], temp_board: Board) -> List[str]:
        positions = [(r, c) for r, c, _ in placements]
        return [
            "".join(temp_board.grid[r][c].letter for r, c in cells)
            for cells in self._get_formed_word_cells(positions, temp_board)
        ]

    # ------------------------------------------------------------------
    # Actions humaines
    # ------------------------------------------------------------------

    # ------------------------------------------------------------------
    # Joker : convention de placement
    # ------------------------------------------------------------------
    # Dans une liste de placements (r, c, lettre) :
    #   - lettre MAJUSCULE  → tuile normale du chevalet (ex. 'E')
    #   - lettre minuscule  → joker '*' du chevalet joué comme cette lettre (ex. 'e')
    # C'est la notation habituelle du Scrabble (les jokers en minuscules).

    @staticmethod
    def _is_joker_letter(letter: str) -> bool:
        return len(letter) == 1 and "a" <= letter <= "z"

    @staticmethod
    def _board_tile_for(letter: str, rack_tile: Tile) -> Tile:
        """Tuile telle qu'elle apparaît sur le plateau."""
        if rack_tile.letter == "*":
            return Tile(letter=letter.upper(), score=0, is_joker=True)
        return rack_tile

    @staticmethod
    def _validate_placement_geometry(
        board: Board,
        placements: List[Tuple[int, int, str]],
    ) -> Optional[str]:
        """
        Vérifie la forme du coup avant toute validation de mots.
        Retourne un message d'erreur, ou None si le placement est légal :
          - au moins une tuile, toutes dans le plateau, sans doublon de case ;
          - toutes sur une même ligne ou une même colonne ;
          - aucun trou : entre la première et la dernière tuile posée, chaque
            case est soit posée maintenant, soit déjà occupée ;
          - si le plateau n'est pas vide, au moins une tuile posée touche
            (orthogonalement) une tuile déjà présente.
        """
        if not placements:
            return "Placement invalide : aucune tuile posée."

        positions = [(r, c) for r, c, _ in placements]
        if any(not (0 <= r < 15 and 0 <= c < 15) for r, c in positions):
            return "Placement invalide : case hors du plateau."
        if len(set(positions)) != len(positions):
            return "Placement invalide : deux tuiles sur la même case."

        rows = {r for r, _ in positions}
        cols = {c for _, c in positions}
        if len(rows) > 1 and len(cols) > 1:
            return "Placement invalide : les tuiles doivent être sur une même ligne ou colonne."

        placed = set(positions)

        def occupied(r: int, c: int) -> bool:
            return (r, c) in placed or board.grid[r][c] is not None

        if len(rows) == 1:
            r = next(iter(rows))
            gap = any(not occupied(r, c) for c in range(min(cols), max(cols) + 1))
        else:
            c = next(iter(cols))
            gap = any(not occupied(r, c) for r in range(min(rows), max(rows) + 1))
        if gap:
            return "Placement invalide : les tuiles posées doivent former un seul mot continu."

        board_empty = all(board.grid[r][c] is None for r in range(15) for c in range(15))
        if not board_empty:
            touches = any(
                0 <= r + dr < 15 and 0 <= c + dc < 15 and board.grid[r + dr][c + dc] is not None
                for r, c in positions
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1))
            )
            if not touches:
                return "Placement invalide : le mot doit toucher une tuile déjà sur le plateau."

        return None

    def play_word(
        self,
        game_id: str,
        player_id: int,
        placements: List[Tuple[int, int, str]]
    ) -> Tuple[bool, str]:
        current_game = self.get_game(game_id)
        if not current_game:
            return (False, "Partie non trouvée.")
        if current_game.status != GameStatus.ACTIVE:
            return (False, f"La partie est {current_game.status.value}.")
        if current_game.players[current_game.current_player_index].id != player_id:
            return (False, "Ce n'est pas le tour de ce joueur.")

        current_player = current_game.players[current_game.current_player_index]

        error = self._validate_placement_geometry(current_game.board, placements)
        if error:
            return (False, error)

        temp_board = deepcopy(current_game.board)
        tiles_to_place: List[Tuple[int, int, Tile]] = []   # tuiles telles que posées
        rack_tiles_used: List[Tile] = []                    # tuiles retirées du chevalet

        for r, c, l in placements:
            if temp_board.grid[r][c] is not None:
                return (False, "Placement invalide : une case est déjà occupée.")

            is_joker = self._is_joker_letter(l)
            if not is_joker and not ("A" <= l <= "Z" and len(l) == 1):
                return (False, "Placement invalide : choisissez la lettre représentée par le joker.")
            rack_letter = "*" if is_joker else l

            # Exclut les tuiles déjà utilisées dans ce coup : sans ça, poser deux
            # fois la même lettre réutilisait la même tuile du chevalet.
            rack_tile = next(
                (
                    t for t in current_player.rack
                    if t.letter == rack_letter and not any(t is used for used in rack_tiles_used)
                ),
                None,
            )
            if not rack_tile:
                if is_joker:
                    return (False, "Aucun joker disponible dans le rack.")
                return (False, f"Tuile '{l}' non trouvée dans le rack.")

            board_tile = self._board_tile_for(l, rack_tile)
            temp_board.grid[r][c] = board_tile
            tiles_to_place.append((r, c, board_tile))
            rack_tiles_used.append(rack_tile)

        formed_words = self._get_formed_words(placements, temp_board)

        if not formed_words:
            return (False, "Placement illégal : aucun mot formé.")

        board_empty = all(current_game.board.grid[r][c] is None for r in range(15) for c in range(15))
        if board_empty and (7, 7) not in [(r, c) for r, c, _ in placements]:
            return (False, "Le premier mot doit passer par la case centrale (7, 7).")

        for word in formed_words:
            if not self.is_word_valid(word, current_game.language):
                return (False, f"Mot invalide : {word}.")

        score = self._calculate_score(tiles_to_place, temp_board)
        for r, c, tile in tiles_to_place:
            current_game.board.grid[r][c] = tile
        for rack_tile in rack_tiles_used:
            current_player.rack.remove(rack_tile)

        current_player.score += score
        new_tiles = self._draw_tiles(current_game, len(placements))
        current_player.rack.extend(new_tiles)
        current_game.passes_count = 0
        current_game.moves.append(Move(
            player_id=player_id, kind="play", words=formed_words, score=score,
            cells=[[r, c] for r, c, _ in placements],
        ))
        self._check_game_over(current_game)

        if current_game.status == GameStatus.ACTIVE:
            current_game.current_player_index = (
                current_game.current_player_index + 1
            ) % len(current_game.players)

        return (True, "Mot joué avec succès.")

    def pass_turn(self, game_id: str, player_id: int) -> Tuple[bool, str]:
        current_game = self.get_game(game_id)
        if not current_game:
            return (False, "Partie non trouvée.")
        if current_game.players[current_game.current_player_index].id != player_id:
            return (False, "Ce n'est pas le tour de ce joueur.")

        current_game.passes_count += 1
        current_game.moves.append(Move(player_id=player_id, kind="pass"))
        self._check_game_over(current_game)

        if current_game.status == GameStatus.ACTIVE:
            current_game.current_player_index = (
                current_game.current_player_index + 1
            ) % len(current_game.players)

        return (True, "Tour passé.")

    def swap_tiles(
        self,
        game_id: str,
        player_id: int,
        letters_to_swap: List[str]
    ) -> Tuple[bool, str]:
        current_game = self.get_game(game_id)
        if not current_game:
            return (False, "Partie non trouvée.")
        if current_game.players[current_game.current_player_index].id != player_id:
            return (False, "Ce n'est pas le tour de ce joueur.")
        if len(current_game.remaining_tiles) < len(letters_to_swap):
            return (False, "Pas assez de lettres dans le sac.")

        current_player = current_game.players[current_game.current_player_index]
        swapped_tiles: List[Tile] = []

        for letter in letters_to_swap:
            tile_to_remove = next((t for t in current_player.rack if t.letter == letter), None)
            if not tile_to_remove:
                return (False, f"Tuile '{letter}' introuvable dans le rack.")
            try:
                current_player.rack.remove(tile_to_remove)
                swapped_tiles.append(tile_to_remove)
            except ValueError:
                return (False, f"Erreur interne: tuile {letter} non trouvée.")

        new_tiles = self._draw_tiles(current_game, len(letters_to_swap))
        current_player.rack.extend(new_tiles)
        current_game.remaining_tiles.extend([t.letter for t in swapped_tiles])
        random.shuffle(current_game.remaining_tiles)
        current_game.moves.append(Move(player_id=player_id, kind="swap", count=len(letters_to_swap)))
        current_game.current_player_index = (
            current_game.current_player_index + 1
        ) % len(current_game.players)
        current_game.passes_count = 0

        return (True, "Lettres échangées avec succès.")

    def shuffle_rack(self, current_game: GameState, player_id: int) -> None:
        player = next((p for p in current_game.players if p.id == player_id), None)
        if player:
            random.shuffle(player.rack)
        else:
            raise ValueError("Joueur non trouvé dans la partie.")

    def abandon_game(self, game_id: str, abandoning_player_id: int) -> tuple[bool, str, "GameState | None"]:
        """
        Le joueur humain abandonne la partie.

        - Marque la partie FINISHED
        - Désigne l'IA comme gagnante
        - Retire la partie de active_games (libère la mémoire)
        - Retourne (success, message, final_game_state)
        """
        current_game = self.get_game(game_id)
        if not current_game:
            return (False, "Partie introuvable.", None)

        if current_game.status == GameStatus.FINISHED:
            return (False, "La partie est déjà terminée.", current_game)

        # Identifier le joueur qui abandonne et l'adversaire
        abandoning_player = next(
            (p for p in current_game.players if p.id == abandoning_player_id), None
        )
        if not abandoning_player:
            return (False, "Joueur introuvable dans cette partie.", None)

        winner = next(
            (p for p in current_game.players if p.id != abandoning_player_id), None
        )
        if not winner:
            return (False, "Adversaire introuvable.", None)

        # Finaliser la partie
        current_game.status = GameStatus.FINISHED
        current_game.winner_name = winner.name
        current_game.winner_id = winner.id
        current_game.is_draw = False

        # Snapshot avant suppression (pour la réponse HTTP)
        final_state = current_game.model_copy(deep=True)

        # Nettoyer la mémoire
        self.active_games.pop(game_id, None)
        self.game_difficulty.pop(game_id, None)

        return (True, f"{abandoning_player.name} a abandonné. {winner.name} remporte la partie.", final_state)
    
    # ------------------------------------------------------------------
    # Fin de partie
    # ------------------------------------------------------------------
    def _finalize_scores(self, current_game: GameState, deduct_racks: bool = True) -> Optional[Player]:
        """
        Décompte final (règle officielle) :
          - chaque joueur retire de son score la valeur des lettres restées
            sur son chevalet ;
          - le joueur qui a vidé son chevalet (sac vide) ajoute à son score
            la somme des lettres restées chez les autres.
        deduct_racks=False (score à atteindre) : la partie s'arrête net, les
        scores restent ceux du plateau.
        Le gagnant est désigné par son identifiant. Égalité de score en tête :
        match nul (is_draw), sans gagnant. Retourne le gagnant ou None.
        """
        if current_game.status != GameStatus.FINISHED:
            raise Exception("Jeu non terminé.")

        went_out = next(
            (p for p in current_game.players if not p.rack and not current_game.remaining_tiles),
            None,
        )
        leftover = 0
        for player in (current_game.players if deduct_racks else []):
            rack_points = sum(tile.score for tile in player.rack)
            player.score -= rack_points
            leftover += rack_points
        if went_out is not None and deduct_racks:
            # Avant : la prime additionnait les chevalets vides, donc valait toujours 0
            went_out.score += leftover

        best = max(p.score for p in current_game.players)
        leaders = [p for p in current_game.players if p.score == best]
        if len(leaders) > 1:
            current_game.is_draw = True
            current_game.winner_name = None
            current_game.winner_id = None
            return None

        winner = leaders[0]
        current_game.is_draw = False
        current_game.winner_name = winner.name
        current_game.winner_id = winner.id
        return winner

    def _check_game_over(self, current_game: GameState) -> Optional[Player]:
        if current_game.status == GameStatus.FINISHED:
            return None

        if not current_game.remaining_tiles:
            for player in current_game.players:
                if not player.rack:
                    current_game.status = GameStatus.FINISHED
                    return self._finalize_scores(current_game)

        if current_game.passes_count >= (current_game.max_passes or 6):
            current_game.status = GameStatus.FINISHED
            return self._finalize_scores(current_game)

        # Score à atteindre (règle de partie) : fin dès qu'un joueur l'atteint
        target = current_game.target_score
        if target and any(p.score >= target for p in current_game.players):
            current_game.status = GameStatus.FINISHED
            return self._finalize_scores(current_game, deduct_racks=False)

        return None

    # ------------------------------------------------------------------
    # Moteur IA multi-niveaux
    # ------------------------------------------------------------------
    def _get_anchor_squares(self, board: Board) -> List[Tuple[int, int]]:
        """
        Retourne les cases vides adjacentes à une case occupée
        (points d'ancrage où l'IA peut commencer à poser des mots).
        Si le plateau est vide, retourne la case centrale.
        """
        anchors = set()
        board_empty = True

        for r in range(15):
            for c in range(15):
                if board.grid[r][c] is not None:
                    board_empty = False
                    for dr, dc in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                        nr, nc = r + dr, c + dc
                        if 0 <= nr < 15 and 0 <= nc < 15 and board.grid[nr][nc] is None:
                            anchors.add((nr, nc))

        if board_empty:
            anchors.add((7, 7))

        return list(anchors)

    def _get_cross_checks(
        self,
        board: "Board",
        anchors: List[Tuple[int, int]],
        horizontal: bool,
        language: str = DEFAULT_GAME_LANGUAGE,
    ) -> Dict[Tuple[int, int], Set[str]]:
        """
        Pour chaque case-ancre, calcule l'ensemble des lettres qui peuvent
        y être posées sans créer de mot perpendiculaire invalide.
 
        Si aucun voisin perpendiculaire n'existe, toutes les lettres sont
        autorisées (ensemble vide = pas de contrainte → traité côté appelant).
 
        horizontal=True  → on pose un mot horizontal, les mots croisés sont
                            verticaux (on vérifie les voisins N/S de l'ancre).
        horizontal=False → on pose un mot vertical, on vérifie les voisins E/O.
        """
        cross_checks: Dict[Tuple[int, int], Set[str]] = {}
 
        for (r, c) in anchors:
            # Direction perpendiculaire à la pose
            if horizontal:
                # voisins verticaux : regarder N et S
                top, bot = r - 1, r + 1
                has_neighbor = (
                    (0 <= top and board.grid[top][c] is not None) or
                    (bot < 15 and board.grid[bot][c] is not None)
                )
            else:
                # voisins horizontaux : regarder O et E
                left, right = c - 1, c + 1
                has_neighbor = (
                    (0 <= left and board.grid[r][left] is not None) or
                    (right < 15 and board.grid[r][right] is not None)
                )
 
            if not has_neighbor:
                # Aucune contrainte perpendiculaire : toutes les lettres OK
                cross_checks[(r, c)] = set(self._ALPHABET + "*")
                continue
 
            valid_letters: Set[str] = set()
            for letter in self._ALPHABET:
                # Construire le mot perpendiculaire que formerait cette lettre
                if horizontal:
                    # Remonter vers le haut
                    rr = r - 1
                    while rr >= 0 and board.grid[rr][c] is not None:
                        rr -= 1
                    rr += 1
                    word = ""
                    while rr < 15:
                        if rr == r:
                            word += letter
                        elif board.grid[rr][c] is not None:
                            word += board.grid[rr][c].letter
                        else:
                            break
                        rr += 1
                else:
                    cc = c - 1
                    while cc >= 0 and board.grid[r][cc] is not None:
                        cc -= 1
                    cc += 1
                    word = ""
                    while cc < 15:
                        if cc == c:
                            word += letter
                        elif board.grid[r][cc] is not None:
                            word += board.grid[r][cc].letter
                        else:
                            break
                        cc += 1
 
                if len(word) == 1 or self.is_word_valid(word, language):
                    valid_letters.add(letter)
 
            # Le joker peut toujours se substituer à n'importe quelle lettre valide
            if valid_letters:
                valid_letters.add("*")
 
            cross_checks[(r, c)] = valid_letters
 
        return cross_checks

    def _try_place_word(
        self,
        word: str,
        anchor_r: int,
        anchor_c: int,
        horizontal: bool,
        board: Board,
        rack: List[Tile],
        use_bonuses: bool,
        bonus_filter: Optional[List[str]] = None,
        language: str = DEFAULT_GAME_LANGUAGE,
    ) -> Optional[Tuple[List[Tuple[int, int, str]], int]]:
        """
        Tente de placer `word` en partant de (anchor_r, anchor_c).
        Retourne (placements, score) si valide, None sinon.
        """
        placements: List[Tuple[int, int, str]] = []
        rack_copy = list(rack)

        for i, letter in enumerate(word):
            if horizontal:
                r, c = anchor_r, anchor_c + i
            else:
                r, c = anchor_r + i, anchor_c

            if not (0 <= r < 15 and 0 <= c < 15):
                return None

            existing = board.grid[r][c]
            if existing is not None:
                # La case est déjà occupée : la lettre doit correspondre
                if existing.letter != letter:
                    return None
            else:
                # On doit utiliser une tuile du rack
                tile = next((t for t in rack_copy if t.letter == letter), None)
                played = letter
                if tile is None:
                    # Essayer avec un joker (noté en minuscule)
                    tile = next((t for t in rack_copy if t.letter == '*'), None)
                    if tile is None:
                        return None
                    played = letter.lower()
                rack_copy.remove(tile)
                placements.append((r, c, played))

        if not placements:
            return None  # Aucune tuile posée (mot entier déjà sur le plateau)

        # Vérification : au moins une tuile posée touche le plateau existant OU est en (7,7)
        has_anchor = False
        for r, c, _ in placements:
            for dr, dc in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nr, nc = r + dr, c + dc
                if 0 <= nr < 15 and 0 <= nc < 15 and board.grid[nr][nc] is not None:
                    has_anchor = True
                    break
        if not has_anchor and not ((7, 7) in [(r, c) for r, c, _ in placements]):
            return None

        # Simulation du plateau temporaire
        temp_board = deepcopy(board)
        tiles_to_place: List[Tuple[int, int, Tile]] = []
        rack_sim = list(rack)

        for r, c, letter in placements:
            rack_letter = "*" if self._is_joker_letter(letter) else letter
            rack_tile = next((t for t in rack_sim if t.letter == rack_letter), None)
            if rack_tile is None:
                return None
            rack_sim.remove(rack_tile)
            tile = self._board_tile_for(letter, rack_tile)
            temp_board.grid[r][c] = tile
            tiles_to_place.append((r, c, tile))

        # Validation des mots formés
        formed_words = self._get_formed_words(placements, temp_board)
        if not formed_words:
            return None

        for w in formed_words:
            if not self.is_word_valid(w, language):
                return None

        score = self._calculate_score(tiles_to_place, temp_board, use_bonuses=use_bonuses, bonus_filter=bonus_filter)
        return (placements, score)

    def _find_best_move(
        self,
        current_game: "GameState",
        current_player: "Player",
        difficulty: str,
    ) -> Optional[Tuple[List[Tuple[int, int, str]], int]]:
        """
        Cherche le meilleur coup pour l'IA selon son niveau.
 
        Optimisations v2 :
        - Cache rack : les mots filtrés (rack_can_spell + longueur) sont mis en
          cache par composition de rack.  Coût O(1) si le rack n'a pas changé.
        - Cross-check : avant d'appeler _try_place_word (deepcopy coûteux), on
          vérifie que la lettre posée à chaque ancre est compatible avec les mots
          perpendiculaires déjà sur le plateau.  Réduit les tentatives de ~70 %.
        """
        config         = AI_CONFIG[difficulty]
        max_len        = config["max_word_length"]
        min_len        = config["min_word_length"]
        use_bonuses    = config["use_bonuses"]
        bonus_filter   = config.get("bonus_filter", None)
        mistake_chance = config["mistake_chance"]
        prefer_short   = config["prefer_short_words"]
        pool_size      = config["candidate_pool"]
        pick_strategy  = config["pick_strategy"]
 
        anchors = self._get_anchor_squares(current_game.board)
        board_empty = all(
            current_game.board.grid[r][c] is None
            for r in range(15) for c in range(15)
        )
 
        # ── 1. Cache rack ────────────────────────────────────────
        language = current_game.language
        rack_letter_list = [t.letter for t in current_player.rack]
        cache_key = (tuple(sorted(rack_letter_list)), min_len, max_len, language)
 
        if cache_key in self._rack_word_cache:
            candidate_words = self._rack_word_cache[cache_key]
        else:
            joker_count = rack_letter_list.count("*")
 
            def rack_can_spell(word: str) -> bool:
                available = list(rack_letter_list)
                jokers_needed = 0
                for ch in word:
                    if ch in available:
                        available.remove(ch)
                    else:
                        jokers_needed += 1
                        if jokers_needed > joker_count:
                            return False
                return True
 
            filtered = [
                w for w in self.words_for(language)
                if min_len <= len(w) <= max_len and rack_can_spell(w)
            ]
            # On limite la taille du cache (évite une fuite mémoire en fin de partie)
            if len(self._rack_word_cache) > 256:
                self._rack_word_cache.clear()
            self._rack_word_cache[cache_key] = filtered
            candidate_words = filtered
 
        # Sous-échantillonnage selon le niveau
        if len(candidate_words) > pool_size:
            candidate_words = random.sample(candidate_words, pool_size)
 
        if prefer_short:
            candidate_words.sort(key=len)
 
        # ── 2. Cross-checks par direction ───────────────────────
        # Calculés une seule fois par appel (26 lettres × nb_ancres × 2 directions)
        cross_h = self._get_cross_checks(current_game.board, anchors, horizontal=True, language=language)
        cross_v = self._get_cross_checks(current_game.board, anchors, horizontal=False, language=language)
 
        # ── 3. Génération des coups candidats ───────────────────
        leave_weight = LEAVE_WEIGHT_BY_DIFFICULTY.get(difficulty, 0.0)
        has_joker    = any(t.letter == "*" for t in current_player.rack)
 
        # ── 3. Génération des coups candidats ───────────────────
        # Chaque candidat : (placements, score_réel, score_combiné)
        candidates: List[Tuple[List[Tuple[int, int, str]], int, float]] = []
 
        for word in candidate_words:
            word_len = len(word)
            for anchor_r, anchor_c in anchors:
                for horizontal in [True, False]:
                    cross_map = cross_h if horizontal else cross_v
 
                    for offset in range(word_len):
                        start_r = anchor_r - (0 if horizontal else offset)
                        start_c = anchor_c - (offset if horizontal else 0)
 
                        if start_r < 0 or start_c < 0:
                            continue
 
                        # Pré-filtre cross-check (inchangé depuis patch v1)
                        cross_ok = True
                        for i, letter in enumerate(word):
                            r = start_r + (0 if horizontal else i)
                            c = start_c + (i if horizontal else 0)
                            if not (0 <= r < 15 and 0 <= c < 15):
                                cross_ok = False
                                break
                            existing = current_game.board.grid[r][c]
                            if existing is None:
                                allowed = cross_map.get((r, c), set(self._ALPHABET + "*"))
                                if letter not in allowed and "*" not in allowed:
                                    cross_ok = False
                                    break
                        if not cross_ok:
                            continue
 
                        if board_empty:
                            positions = [
                                (start_r, start_c + i) if horizontal
                                else (start_r + i, start_c)
                                for i in range(word_len)
                            ]
                            if (7, 7) not in positions:
                                continue
 
                        # ── Tentative standard ──────────────────
                        result = self._try_place_word(
                            word, start_r, start_c, horizontal,
                            current_game.board, current_player.rack,
                            use_bonuses, bonus_filter, language=language,
                        )
 
                        if result:
                            placements, score = result
                            # Évaluation du leave
                            if leave_weight > 0:
                                used     = [l for _, _, l in placements]
                                leave_v  = self._evaluate_leave(current_player.rack, used)
                                combined = score + leave_weight * leave_v
                            else:
                                combined = float(score)
                            candidates.append((placements, score, combined))
 
                        # ── Tentative joker intelligent ──────────
                        # Seulement si le rack contient un joker ET que le
                        # mot n'a pas déjà été résolu ci-dessus.
                        elif has_joker:
                            joker_result = self._best_joker_word(
                                word, start_r, start_c, horizontal,
                                current_game.board, current_player.rack,
                                use_bonuses, bonus_filter, language=language,
                            )
                            if joker_result:
                                placements, score, _ = joker_result
                                if leave_weight > 0:
                                    used     = [l for _, _, l in placements]
                                    leave_v  = self._evaluate_leave(current_player.rack, used)
                                    combined = score + leave_weight * leave_v
                                else:
                                    combined = float(score)
                                candidates.append((placements, score, combined))
 
        if not candidates:
            return None
 
        # ── 4. Erreur volontaire ─────────────────────────────────
        if mistake_chance > 0 and random.random() < mistake_chance:
            return None
 
        # ── 5. Sélection selon la stratégie ─────────────────────
        # Trier par score combiné (leave inclus) décroissant
        candidates.sort(key=lambda x: x[2], reverse=True)
 
        def pick(entry):
            """Retourne (placements, score_réel) — format attendu par l'appelant."""
            return (entry[0], entry[1])
 
        if pick_strategy == "random":
            return pick(random.choice(candidates))
        if pick_strategy == "worst_5":
            worst = candidates[-5:] if len(candidates) >= 5 else candidates
            return pick(random.choice(worst))
        if pick_strategy == "top_3":
            return pick(random.choice(candidates[:3]))
        if pick_strategy == "top_2":
            return pick(random.choice(candidates[:2]))
        return pick(candidates[0])   # "best"
 
    def ai_play_turn(self, game_id: str, ai_player_id: int) -> Tuple[bool, str]:
        """
        Exécute le tour de l'IA avec la difficulté configurée.
 
        Nouveautés v2 :
        - Timeout interne (3 s) : si _find_best_move prend trop longtemps
          (dictionnaire très grand + niveau Expert), on replie vers
          échange/passe plutôt que de bloquer le serveur.
        - Invalidation ciblée du cache rack après chaque coup joué
          (les lettres du rack ont changé).
        """
        current_game = self.get_game(game_id)
        if not current_game:
            return (False, "Partie non trouvée.")
 
        current_player = next(
            (p for p in current_game.players if p.id == ai_player_id), None
        )
        if not current_player:
            return (False, "Joueur IA non trouvé.")
 
        difficulty = self.get_difficulty(game_id)
        config     = AI_CONFIG[difficulty]
 
        # ── Timeout via time.monotonic (synchrone, pas d'asyncio ici) ──
        AI_TIMEOUT_S = 3.0
        t0 = time.monotonic()
 
        best_move = self._find_best_move(current_game, current_player, difficulty)
 
        elapsed = time.monotonic() - t0
        if elapsed > AI_TIMEOUT_S:
            # Dépasse le budget temps → on abandonne le résultat trop lent
            best_move = None
 
        if best_move:
            placements, score = best_move
            # Invalider le cache rack AVANT play_word (le rack va changer)
            self._invalidate_rack_cache(current_player)
            success, message = self.play_word(game_id, ai_player_id, placements)
            if success:
                label = config["label"]
                word_played = self._main_word_on_board(current_game.board, placements)
                self.last_ai_move[game_id] = {"kind": "play", "word": word_played, "score": score}
                return (True, f"L'IA ({label}) joue «\u202f{word_played}\u202f» pour {score} pts.")
            # Cas rare : validation finale refusée
            self.last_ai_move[game_id] = {"kind": "pass"}
            return self.pass_turn(game_id, ai_player_id)
 
        # ── Repli : échange ou passe ─────────────────────────────
        can_swap = (
            config["swap_instead_of_pass"]
            and len(current_game.remaining_tiles) >= 7
            and len(current_player.rack) == 7
        )
 
        if can_swap:
            current_player.rack.sort(key=lambda t: t.score)
            n_swap  = config["max_swap_tiles"]
            letters = [t.letter for t in current_player.rack[:n_swap]]
            if letters:
                self._invalidate_rack_cache(current_player)
                success, message = self.swap_tiles(game_id, ai_player_id, letters)
                if success:
                    label = config["label"]
                    self.last_ai_move[game_id] = {"kind": "swap", "count": len(letters)}
                    return (True, f"L'IA ({label}) échange {n_swap} lettre(s).")
 
        self.last_ai_move[game_id] = {"kind": "pass"}
        return self.pass_turn(game_id, ai_player_id)

    def suggest_move(self, game_id: str, player_id: int) -> Optional[Dict]:
        """
        Indice (lot A3) : meilleur coup possible pour ce joueur, calculé comme
        l'IA « Expert » (aucune erreur, meilleur score), SANS le jouer.
        Retourne {"placements": [[r, c, lettre], …], "word": str, "score": int}
        ou None si aucun mot n'est possible avec ce chevalet.
        Lettres en minuscules dans placements = jokers (notation du jeu).
        """
        current_game = self.get_game(game_id)
        if not current_game:
            return None
        player = next((p for p in current_game.players if p.id == player_id), None)
        if player is None:
            return None
        best = self._find_best_move(current_game, player, AIDifficulty.HARD)
        if not best:
            return None
        placements, score = best
        # Mot principal lu sur une copie du plateau où le coup est posé
        board = deepcopy(current_game.board)
        for r, c, letter in placements:
            board.grid[r][c] = Tile(letter=letter.upper(), score=0, is_joker=self._is_joker_letter(letter))
        return {
            "placements": [[r, c, letter] for r, c, letter in placements],
            "word": self._main_word_on_board(board, placements),
            "score": score,
        }

    def _main_word_on_board(self, board: Board, placements: List[Tuple[int, int, str]]) -> str:
        """
        Mot principal formé par un coup, lu sur le plateau (lettres déjà posées
        comprises). Les jokers sont rendus en minuscules, comme au Scrabble.
        """
        positions = [(r, c) for r, c, _ in placements]
        words = self._get_formed_word_cells(positions, board)
        if not words:
            return "".join(l for _, _, l in placements)
        return "".join(
            board.grid[r][c].letter.lower() if board.grid[r][c].is_joker else board.grid[r][c].letter
            for r, c in words[0]
        )

    def _invalidate_rack_cache(self, player: "Player") -> None:
        """
        Supprime toutes les entrées du cache dont la clé commence par les
        lettres actuelles du joueur.  Appelé avant tout changement de rack.
        """
        current_sorted = tuple(sorted(t.letter for t in player.rack))
        keys_to_delete = [
            k for k in self._rack_word_cache
            if k[0] == current_sorted
        ]
        for k in keys_to_delete:
            del self._rack_word_cache[k]

    # ------------------------------------------------------------------
    # Évaluation du leave
    # ------------------------------------------------------------------
    def _evaluate_leave(self, rack: List["Tile"], used_letters: List[str]) -> float:
        """
        Calcule la valeur heuristique des lettres qui resteront en main
        après avoir joué `used_letters`.
 
        Principe :
        - On retire du rack (copie) les lettres utilisées.
        - On somme LEAVE_VALUES pour chaque lettre restante.
        - On pénalise les racks déséquilibrés (trop de consonnes dures
          ou trop de voyelles sans consonnes utiles).
 
        Retourne un float (peut être négatif si le leave est mauvais).
        """
        remaining = list(rack)  # copie
 
        for letter in used_letters:
            tile = next((t for t in remaining if t.letter == letter), None)
            if tile is None:
                # Lettre jouée via joker
                tile = next((t for t in remaining if t.letter == "*"), None)
            if tile:
                remaining.remove(tile)
 
        if not remaining:
            # Scrabble ! Bonus déjà géré par _calculate_score (+50 pts).
            # On renvoie une valeur positive pour ne pas pénaliser ce cas.
            return 5.0
 
        # Somme brute des valeurs individuelles
        base_value = sum(LEAVE_VALUES.get(t.letter, 0.0) for t in remaining)
 
        # Pénalité de déséquilibre voyelles/consonnes
        vowels    = sum(1 for t in remaining if t.letter in "AEIOUY")
        consonants = len(remaining) - vowels
        imbalance  = abs(vowels - consonants)
        balance_penalty = imbalance * 0.3   # 0.3 pt par lettre en excès
 
        # Pénalité doublon (deux Q, deux W… très gênant)
        from collections import Counter
        counts = Counter(t.letter for t in remaining)
        duplicate_penalty = sum(
            0.5 * (n - 1)
            for letter, n in counts.items()
            if n > 1 and letter not in "AEIOURS"  # doublons de lettres rares
        )
 
        return base_value - balance_penalty - duplicate_penalty
 
    # ------------------------------------------------------------------
    # Joker intelligent
    # ------------------------------------------------------------------
    def _best_joker_word(
        self,
        word_template: str,
        anchor_r: int,
        anchor_c: int,
        horizontal: bool,
        board: "Board",
        rack: List["Tile"],
        use_bonuses: bool,
        bonus_filter: Optional[List[str]],
        language: str = DEFAULT_GAME_LANGUAGE,
    ) -> Optional[Tuple[List[Tuple[int, int, str]], int, str]]:
        """
        Lorsqu'un mot nécessite un joker ('*' dans le rack), teste toutes
        les assignations de lettre possibles et retourne la meilleure.
 
        Stratégie de sélection :
        - Pour chaque lettre candidate A-Z, on tente _try_place_word sur
          le mot avec cette lettre substituée au joker.
        - On évalue chaque résultat avec score + leave_value pondérée.
        - On retourne le placement, son score réel, et la lettre assignée.
 
        Retourne (placements, score, lettre_assignée) ou None.
        """
        if "*" not in [t.letter for t in rack]:
            return None  # Pas de joker dans le rack
 
        best_result = None
        best_combined = -999.0
 
        # Identifier la position du joker dans le mot template
        # (le mot template utilise des lettres normales ; on cherche
        #  quelle lettre n'est pas dans le rack sans joker)
        rack_no_joker = [t for t in rack if t.letter != "*"]
        rack_letters  = [t.letter for t in rack_no_joker]
 
        # Lettres du mot qu'on ne peut PAS couvrir sans joker
        available = list(rack_letters)
        joker_positions = []  # indices dans word_template nécessitant le joker
        for i, ch in enumerate(word_template):
            if ch in available:
                available.remove(ch)
            else:
                joker_positions.append(i)
 
        if not joker_positions:
            return None  # Pas besoin de joker pour ce mot
 
        # On ne gère qu'un seul joker à la fois (cas le plus fréquent).
        # Si deux jokers sont nécessaires, on les laisse à _try_place_word.
        if len(joker_positions) > 1:
            return None
 
        joker_idx = joker_positions[0]
 
        for candidate_letter in self._ALPHABET:
            # Construire le mot avec le joker assigné à candidate_letter
            word_with_joker = (
                word_template[:joker_idx]
                + candidate_letter
                + word_template[joker_idx + 1:]
            )
 
            # Le mot doit exister dans le dictionnaire avec cette lettre
            if not self.is_word_valid(word_with_joker, language):
                continue
 
            result = self._try_place_word(
                word_with_joker,
                anchor_r, anchor_c, horizontal,
                board, rack,
                use_bonuses, bonus_filter, language=language,
            )
            if result is None:
                continue
 
            placements, score = result
 
            # Calculer la valeur du leave pour ce coup
            used = [letter for _, _, letter in placements]
            leave_val   = self._evaluate_leave(rack, used)
            leave_weight = 0.3   # Poids fixe pour le joker (toujours Expert-like)
            combined    = score + leave_weight * leave_val
 
            if combined > best_combined:
                best_combined = combined
                best_result   = (placements, score, candidate_letter)
 
        return best_result

# Fin du fichier: backend/game_logic.py