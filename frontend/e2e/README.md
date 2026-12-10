# Tests de bout en bout (Playwright)

Trois parcours, joués dans un vrai navigateur contre la pile complète :

| Fichier | Parcours |
| --- | --- |
| `auth.spec.js` | Inscription, déconnexion, reconnexion ; mauvais mot de passe refusé |
| `solo.spec.js` | Partie solo : démarrer, passer, l'IA joue, reprise après rechargement |
| `multiplayer.spec.js` | Deux joueurs : création de salle, code, rejoindre, la main passe de l'un à l'autre |

Aucun service réel n'est touché. Firebase tourne en émulateurs (Auth et base temps
réel, projet de démo `demo-scrabble`, avec les vraies règles `database.rules.json`).
Le backend utilise une base PostgreSQL de test, construite par `alembic upgrade head`.

## En CI

Job `e2e` de `.github/workflows/ci.yml`, sur chaque PR. En cas d'échec, le rapport
(captures, traces) est joint au run, dans l'artefact `playwright-report`.

## En local

Prérequis : Java 11+ (émulateurs Firebase), Python avec `backend/requirements.txt`,
et une base PostgreSQL vide :

```bash
createuser -P e2e        # mot de passe : e2e
createdb -O e2e e2e
```

Puis, dans `frontend/` :

```bash
npx playwright install chromium   # une fois
npm run e2e                       # émulateurs + backend + frontend + tests
```

Une autre base : `E2E_DATABASE_URL=postgresql://…`.

Pour lancer un seul test ou le suivre à l'écran, démarre les émulateurs à part :

```bash
# terminal 1
npx firebase-tools@15 emulators:start --config ../firebase.json --only auth,database --project demo-scrabble
# terminal 2
npx playwright test e2e/solo.spec.js --headed
```

Pas besoin de vider la base entre deux lancements : chaque test crée ses propres comptes.
