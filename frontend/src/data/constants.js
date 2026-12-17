// frontend/src/data/constants.js

// Définition des valeurs des lettres officielles du Scrabble
export const POINTS_LETTRES = {
    'A': 1, 'B': 3, 'C': 3, 'D': 2, 'E': 1, 'F': 4, 'G': 2, 'H': 4,
    'I': 1, 'J': 8, 'K': 10, 'L': 1, 'M': 2, 'N': 1, 'O': 1, 'P': 3,
    'Q': 8, 'R': 1, 'S': 1, 'T': 1, 'U': 1, 'V': 4, 'W': 10, 'X': 10,
    'Y': 10, 'Z': 10, '*': 0 
};

// Valeurs du Scrabble anglais (édition nord-américaine) — miroir de POINTS_LETTRES_EN (backend)
export const POINTS_LETTRES_EN = {
    'A': 1, 'B': 3, 'C': 3, 'D': 2, 'E': 1, 'F': 4, 'G': 2, 'H': 4,
    'I': 1, 'J': 8, 'K': 5, 'L': 1, 'M': 3, 'N': 1, 'O': 1, 'P': 3,
    'Q': 10, 'R': 1, 'S': 1, 'T': 1, 'U': 1, 'V': 4, 'W': 4, 'X': 8,
    'Y': 4, 'Z': 10, '*': 0
};

/** Valeurs des lettres d'une langue de jeu ('fr' par défaut). */
export const letterPoints = (language) => (language === 'en' ? POINTS_LETTRES_EN : POINTS_LETTRES);

// Plateau Verbatile : disposition en « moulinet » (identique après un quart de tour),
// miroir de BONUS (backend/api/game_logic.py). 8 TM, 17 DM (dont le centre), 12 TL, 24 DL.
export const BONUS_MAP = {
    '0-13':'TM', '1-0':'TM', '2-10':'TM', '4-2':'TM', '10-12':'TM',
    '12-4':'TM', '13-14':'TM', '14-1':'TM',

    '0-1':'DM', '1-8':'DM', '1-14':'DM', '2-3':'DM', '3-4':'DM',
    '3-12':'DM', '4-11':'DM', '6-1':'DM', '8-13':'DM',
    '10-3':'DM', '11-2':'DM', '11-10':'DM', '12-11':'DM', '13-0':'DM',
    '13-6':'DM', '14-13':'DM',

    '1-11':'TL', '2-5':'TL', '3-1':'TL', '5-8':'TL', '5-12':'TL',
    '6-5':'TL', '8-9':'TL', '9-2':'TL', '9-6':'TL', '11-13':'TL',
    '12-9':'TL', '13-3':'TL',

    '0-9':'DL', '1-2':'DL', '1-6':'DL', '2-13':'DL', '3-8':'DL',
    '4-5':'DL', '5-0':'DL', '5-6':'DL', '5-10':'DL', '6-3':'DL',
    '6-9':'DL', '6-13':'DL', '8-1':'DL', '8-5':'DL', '8-11':'DL',
    '9-4':'DL', '9-8':'DL', '9-14':'DL', '10-9':'DL', '11-6':'DL',
    '12-1':'DL', '13-8':'DL', '13-12':'DL', '14-5':'DL',
    '7-7':'DM',
};