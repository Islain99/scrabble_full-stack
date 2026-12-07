// src/sentryClient.js
// Seules les fonctions de Sentry utilisées par src/monitoring.js : importées
// nommément pour que le build écarte le reste du SDK (replay, feedback…).
// Ce fichier n'est chargé que si VITE_SENTRY_DSN est défini.
export { init, browserTracingIntegration, captureException, setUser } from '@sentry/react';
