import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import { VitePWA } from 'vite-plugin-pwa'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import process from 'node:process'
import seoHead from './seo-head.js'

// Source maps envoyées à Sentry seulement si un jeton est fourni au build
// (Vercel : SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT). Elles sont ensuite
// supprimées de dist/ : jamais servies aux joueurs.
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT)

// https://vite.dev/config/
export default defineConfig({
  build: {
    sourcemap: uploadSourceMaps ? 'hidden' : false,
    rollupOptions: {
      output: {
        // Les bibliothèques changent rarement : dans leurs propres fichiers,
        // le navigateur les garde en cache quand seul le code de l'app change.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          // Socle Firebase utilisé dès le démarrage (connexion). Database et
          // Storage restent dans les morceaux des pages qui les chargent.
          if (/node_modules\/(firebase\/(app|auth)|@firebase\/(app|auth|util|component|logger))\//.test(id)) return 'firebase';
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    // Canonique, image de partage et données structurées (adresse connue au build)
    seoHead(),
    VitePWA({
      // Enregistrement manuel dans src/pwa.js (désactivé dans l'app Capacitor)
      injectRegister: false,
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon.png', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Verbatile',
        short_name: 'Verbatile',
        description: 'Le jeu de lettres bilingue, en solo contre l\'IA ou en multijoueur.',
        lang: 'fr',
        dir: 'ltr',
        theme_color: '#4A1F3D',
        background_color: '#F6F1E7',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        categories: ['games'],
        icons: [
          { src: 'icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Seul l'app shell est mis en cache : l'API (Railway) et Firebase
        // restent en réseau, le jeu a besoin d'une connexion.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        navigateFallback: '/index.html',
        // Ne jamais intercepter les pages d'auth Firebase (/__/auth/...)
        navigateFallbackDenylist: [/^\/__\//],
        cleanupOutdatedCaches: true,
        // Notifications push (lot 7) : affichage et clic (public/push-sw.js)
        importScripts: ['push-sw.js'],
        // Le bundle principal (Firebase inclus) dépasse la limite par défaut de 2 Mo
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
    // Toujours en dernier : téléverse les source maps produites par le build.
    uploadSourceMaps && sentryVitePlugin({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      // Même nom de version que src/monitoring.js
      release: process.env.VERCEL_GIT_COMMIT_SHA
        ? { name: `scrabble-frontend@${process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12)}` }
        : undefined,
      sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
      telemetry: false,
    }),
  ].filter(Boolean),
})
