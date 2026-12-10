// src/config.js
// URL du backend, lue UNE seule fois depuis l'environnement (Vercel → Environment Variables).
// Aucun domaine de production n'est écrit dans le code : changer de domaine
// = changer VITE_API_BASE_URL puis redéployer (les VITE_* sont figées au build).

const raw = import.meta.env.VITE_API_BASE_URL;

if (!raw && import.meta.env.PROD) {
  console.error('[config] VITE_API_BASE_URL manquante au build : les appels à l\'API vont échouer.');
}

// Sans « / » final : les appels ajoutent eux-mêmes « /api/v2 » ou « /game ».
export const API_BASE_URL = (raw || 'http://localhost:8000').replace(/\/+$/, '');
