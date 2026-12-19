// frontend/src/api/gameService.js
import axios from 'axios';
import { API_BASE_URL } from '../config';
import { api } from './axiosInstance';

const API_URL = `${API_BASE_URL}/game`;

export const startGame = async (playerNames, difficulty = 'medium', language = 'fr') => {
    try {
        const response = await axios.post(
            `${API_URL}/start`,
            playerNames,
            { params: { difficulty, language } }
        );
        return response.data;
    } catch (error) {
        console.error("Erreur au démarrage de la partie:", error);
        throw error;
    }
};

export const getGameStatus = async (gameId) => {
    const response = await axios.get(`${API_URL}/status/${gameId}`);
    return response.data;
};

export const playWord = async (gameId, playerId, placements) => {
    const response = await axios.post(
        `${API_URL}/play/${gameId}?player_id=${playerId}`,
        placements
    );
    return response.data.game_state;
};

export const passTurn = async (gameId, playerId) => {
    const response = await axios.post(`${API_URL}/pass/${gameId}?player_id=${playerId}`);
    return response.data.game_state;
};

export const swapTiles = async (gameId, playerId, letters) => {
    const response = await axios.post(
        `${API_URL}/swap/${gameId}?player_id=${playerId}`,
        letters
    );
    return response.data.game_state;
};

export const shuffleRack = async (gameId, playerId) => {
    const response = await axios.post(`${API_URL}/shuffle/${gameId}?player_id=${playerId}`);
    return response.data.game_state;
};

export const aiPlayTurn = async (gameId) => {
    const response = await axios.post(`${API_URL}/ai/play/${gameId}`);
    return {
        gameState: response.data.game_state,
        message:   response.data.message ?? null,
        // { kind: 'play', word, score } | { kind: 'swap', count } | { kind: 'pass' }
        move:      response.data.move ?? null,
    };
};

export const getDifficulties = async () => {
    const response = await axios.get(`${API_URL}/difficulties`);
    return response.data;
};

export const abandonGame = async (gameId, playerId) => {
    const response = await axios.post(
        `${API_URL}/abandon/${gameId}?player_id=${playerId}`
    );
    // Retourne le GameState final (status FINISHED, winner_name = IA)
    return response.data.game_state;
};

/**
 * Vérificateur de mot : dictionnaire de la partie + chevalet du joueur.
 * Payé en crédits (jeton Firebase requis) : instance `api`, hors /api/v2 comme l'indice.
 */
export const checkWord = async (gameId, playerId, word) =>
    (await api.post(`/game/check-word/${gameId}`, null, {
        baseURL: api.defaults.baseURL.replace(/\/api\/v2\/?$/, ''),
        params: { player_id: playerId, word },
    })).data;
