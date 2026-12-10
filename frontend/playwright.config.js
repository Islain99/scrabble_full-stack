// playwright.config.js — tests de bout en bout (e2e/)
//
// Pile complète, sans aucun service réel :
//   - émulateurs Firebase Auth + base temps réel (lancés par `npm run e2e`,
//     via `firebase emulators:exec`, projet de démo « demo-scrabble ») ;
//   - backend FastAPI sur une base PostgreSQL de test (DATABASE_URL) ;
//   - frontend construit puis servi par `vite preview`.
//
// En local : PostgreSQL démarré, puis `npm run e2e` (voir e2e/README.md).
import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

const API = 'http://127.0.0.1:8000';
const WEB = 'http://localhost:4173';
const PROJECT = 'demo-scrabble';
const DB_URL = process.env.E2E_DATABASE_URL || 'postgresql://e2e:e2e@localhost:5432/e2e';

export default defineConfig({
  testDir: './e2e',
  // Les parcours créent leurs propres comptes : indépendants, mais on reste
  // en série pour ménager le moteur de jeu (IA) et l'émulateur.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WEB,
    locale: 'fr-FR',
    viewport: { width: 1280, height: 860 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 860 },
        // Navigateur déjà installé ailleurs (facultatif, développement local)
        launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {},
      },
    },
  ],
  webServer: [
    {
      // Backend : migrations sur la base de test, puis l'API
      command: 'python -m alembic upgrade head && python -m uvicorn api.index:app --host 127.0.0.1 --port 8000',
      cwd: '../backend',
      url: `${API}/health`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      stdout: 'ignore',   // requêtes SQL (mode dev) : trop verbeux
      stderr: 'pipe',
      env: {
        APP_ENV: 'development',
        DATABASE_URL: DB_URL,
        ALLOWED_ORIGINS: WEB,
        FIREBASE_PROJECT_ID: PROJECT,
        FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
        FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:9000',
        FIREBASE_DATABASE_URL: `https://${PROJECT}-default-rtdb.firebaseio.com`,
        SENTRY_DSN: '',
      },
    },
    {
      // Frontend : build branché sur les émulateurs, servi tel quel
      command: 'npm run build && npx vite preview --host localhost --port 4173 --strictPort',
      url: WEB,
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_API_BASE_URL: API,
        VITE_FIREBASE_EMULATORS: 'true',
        VITE_FIREBASE_API_KEY: 'demo-key',
        VITE_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
        VITE_FIREBASE_PROJECT_ID: PROJECT,
        VITE_FIREBASE_DATABASE_URL: `https://${PROJECT}-default-rtdb.firebaseio.com`,
        VITE_SENTRY_DSN: '',
      },
    },
  ],
});
