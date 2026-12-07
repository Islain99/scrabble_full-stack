// src/monitoring.js
// Suivi des erreurs du navigateur avec Sentry.
//
// - Inactif sans VITE_SENTRY_DSN : le SDK n'est même pas téléchargé.
// - Avec un DSN, le SDK est chargé à part (import dynamique) pour ne pas
//   alourdir le premier affichage. Les erreurs signalées avant son arrivée
//   sont mises en attente puis envoyées.
// - Ce qui part : erreurs JavaScript, promesses rejetées, plantages de rendu
//   React, avec la page, le navigateur et l'identifiant interne du joueur.
//   Jamais son e-mail, son pseudo ni ses jetons (voir scrub).

const DSN = import.meta.env.VITE_SENTRY_DSN;
const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

let sentry = null;                 // module @sentry/react une fois chargé
let pendingUser;                   // undefined = rien à appliquer
const pendingErrors = [];

const isProd = import.meta.env.PROD;

function release() {
  const sha = import.meta.env.VITE_SENTRY_RELEASE || import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA;
  return sha ? `scrabble-frontend@${String(sha).slice(0, 12)}` : undefined;
}

// Retire ce qui pourrait identifier le joueur ou donner accès à son compte.
function scrub(event) {
  if (event.request) {
    delete event.request.cookies;
    if (event.request.headers) delete event.request.headers.Authorization;
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : {};
  return event;
}

function scrubBreadcrumb(crumb) {
  // Requêtes vers l'API : on garde méthode, URL sans paramètres et statut.
  if ((crumb.category === 'xhr' || crumb.category === 'fetch') && crumb.data?.url) {
    crumb.data.url = String(crumb.data.url).split('?')[0];
  }
  return crumb;
}

export async function initMonitoring() {
  if (!DSN || sentry) return;
  try {
    const S = await import('./sentryClient.js');
    S.init({
      dsn: DSN,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || (isProd ? 'production' : 'development'),
      release: release(),
      integrations: [S.browserTracingIntegration()],
      // Part des chargements de page et requêtes tracés : 10 % en production.
      tracesSampleRate: isProd ? 0.1 : 1.0,
      // En-têtes de trace envoyés seulement à notre API (CORS autorisé côté FastAPI).
      tracePropagationTargets: [API_BASE],
      sendDefaultPii: false,
      beforeSend: scrub,
      beforeBreadcrumb: scrubBreadcrumb,
      // Bruit connu, sans action possible de notre côté
      ignoreErrors: [
        'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications',
        /Loading chunk \d+ failed/,
        'Failed to fetch dynamically imported module',
      ],
    });
    sentry = S;
    if (pendingUser !== undefined) S.setUser(pendingUser);
    while (pendingErrors.length) {
      const [error, context] = pendingErrors.shift();
      S.captureException(error, context);
    }
  } catch (err) {
    // Le suivi ne doit jamais empêcher l'app de démarrer.
    console.warn('[monitoring] Sentry non chargé :', err);
  }
}

/** Signale une erreur attrapée par l'app (ex. écran d'erreur React). */
export function captureError(error, context) {
  if (!DSN) return;
  if (sentry) sentry.captureException(error, context);
  else if (pendingErrors.length < 20) pendingErrors.push([error, context]);
}

/** Rattache les erreurs suivantes au joueur connecté (identifiant interne seulement). */
export function setMonitoringUser(id) {
  if (!DSN) return;
  const user = id != null ? { id: String(id) } : null;
  if (sentry) sentry.setUser(user);
  else pendingUser = user;
}
