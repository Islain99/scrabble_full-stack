# Bilan de l'application Scrabble — novembre 2026

Nov 27, 2026 · @Islain Kouam

## Résumé

L'application est complète sur le plan fonctionnel : jeu solo et multijoueur en français et en anglais, réseau social, économie de crédits et dashboard d'administration (lots A1 à A4). Depuis le bilan du 23 octobre, 27 pull requests ont été fusionnées et tous les points critiques de l'époque sont réglés.

Le risque principal n'est plus le code mais l'exploitation : l'API garde encore de l'état en mémoire (une seule instance possible), aucun suivi d'erreurs n'est branché et le paiement des abonnements n'existe pas encore.

État vérifié sur `main` + lot A4 : 248 tests backend réussis (1 ignoré), lint, build et parité des traductions au vert.

## En un coup d'œil

Tous les points ouverts du bilan d'octobre sont réglés, sauf les modèles Pydantic en `class Config` et le dépôt mobile Expo.

| Point | Bilan du 23 octobre | Aujourd'hui (27 novembre) |
| --- | --- | --- |
| Tests backend | 42 réussis | 248 réussis, 1 ignoré (demande une base) |
| Lint ESLint | 39 erreurs, non bloquant | 0 erreur, bloquant en CI |
| Parties solo | En mémoire, perdues au redéploiement | En base (table `solo_games`), pause et reprise |
| Multijoueur | Placement réparé, peu testé | Règles d'hôte, minuteur, salons publics, revanche, classement Elo |
| Langue du jeu | Français seulement | Français (ODS) et anglais (ENABLE) |
| Social | Aucun | Amis, groupes, présence, invitations, messagerie, notifications push |
| Apparence | Thème unique | 10 palettes, modes clair et sombre |
| Administration | Aucune | Dashboard complet (lots A1 à A4) |
| Règles Firebase RTDB | Absentes du dépôt | Versionnées (`database.rules.json`) |
| Migrations Alembic | Contournement `stamp head` | Chaîne propre jusqu'à `0016`, vérifiée en CI |
| Traductions | 232 clés | 1160 clés par langue, parité vérifiée |
| Bundle principal | 702 ko (214 ko compressé) | 302 ko (94 ko compressé) + Firebase 112 ko, pages chargées à la demande |
| Modèles Pydantic `class Config` | 5 | 5 (inchangé) |
| Dépôt `scrabble_mobile` (Expo) | À archiver | À confirmer |

## Fonctionnalités en place

Le périmètre prévu est livré : 125 routes API couvrent le jeu, le social, l'économie et l'administration.

| Domaine | Ce qui existe |
| --- | --- |
| Jeu solo | IA à plusieurs niveaux (dont Difficile), règles officielles de pose et de score, joker, parties sauvegardées avec pause et reprise, indices payants en crédits |
| Multijoueur | Salons privés et publics, règles fixées par l'hôte (minuteur, échange, fin de partie), historique des coups, revanche, classement Elo commun aux deux langues |
| Langues | Interface et jeu en français et en anglais ; langue choisie par partie |
| Social | Codes ami, demandes, groupes, blocage, présence en ligne, invitations à une partie |
| Messagerie | Conversations privées entre amis, groupes, salon universel, chat de partie ; filtre de mots, cadence et liens réglables par l'admin |
| Notifications | Cloche en temps réel et push (web et Android), par catégorie, dont « Annonces » |
| Compte | Profil avec champs exigés par l'admin, confidentialité du profil, export des données, suppression du compte |
| Apparence | 10 palettes en mode clair et sombre, enregistrées dans le compte ; 2 palettes premium |
| Économie | Crédits gagnés (inscription, connexion quotidienne, parties) et dépensés (indices, palettes) ; grand livre sans double crédit |
| Abonnements | Niveaux attribués par l'admin, avec badge et couleur à côté du pseudo ; pas encore de paiement |
| Dashboard admin | Vue d'ensemble et statistiques, gestion des joueurs, journal des actions, paramètres et politique de confidentialité, abonnements, crédits, messagerie, champs du profil, annonces |
| Plateformes | Web (Vercel), PWA installable, application Android via Capacitor, écrans dédiés téléphone portrait et paysage, tutoriel interactif |

## Architecture et qualité

Le code est testé et contrôlé à chaque PR, mais seul le backend a des tests automatisés.

| Mesure | Valeur |
| --- | --- |
| Backend (FastAPI, SQLAlchemy async) | 11 700 lignes, 16 modules dans `app/` |
| Tests backend (pytest) | 4 900 lignes, 14 fichiers, 248 tests |
| Frontend (React 19, Vite 7) | 18 800 lignes JS/JSX + 4 000 lignes CSS, 12 pages, 8 contextes |
| Tests frontend | Aucun |
| Migrations Alembic | 16, dont `0013` à `0016` pour le dashboard |
| Routes API | 125 |
| CI GitHub Actions | Tests, chaîne Alembic hors ligne, parité i18n, lint bloquant, build |

**Déploiement.** Backend sur Railway (migrations au démarrage), frontend sur Vercel, Firebase pour l'authentification, la base temps réel (RTDB) et le push. `main` est protégée : tout passe par une PR avec CI verte.

**Fichiers devenus gros.** `api/game_logic.py` (1 475 lignes), `app/admin/router.py` (1 312) et `app/multiplayer/router.py` (1 173) concentrent beaucoup de logique ; les découper rendra les prochaines évolutions plus sûres.

## Ce qui reste à faire

Rien ne bloque l'usage actuel ; les priorités visent la montée en charge et la monétisation.

### 1. Important : exploitation en production

- **État en mémoire.** Le limiteur de requêtes de l'authentification, le cache du classement, le cache de configuration (30 s) et le cache des parties de `GameEngine` vivent dans le processus. L'API ne peut donc tourner que sur une seule instance Railway. Solution : Redis, ou la base pour le limiteur.
- **Aucun suivi d'erreurs.** Pas de Sentry ni d'équivalent : une erreur en production n'est visible que dans les logs Railway. À brancher côté backend et frontend.
- **Sauvegardes PostgreSQL.** À vérifier : le plan Railway fait-il des sauvegardes automatiques, et une restauration a-t-elle été testée ?

### 2. Important : abonnements payants

- Les niveaux sont attribués à la main. Stripe (paiement, renouvellement, webhooks qui mettent à jour le niveau et sa date d'expiration) est la prochaine brique pour en tirer un revenu.
- Les avantages se limitent au badge et à la couleur ; d'autres avantages (crédits mensuels, indices gratuits) rendraient l'offre plus claire.

### 3. Moyen : dette technique

- **Tests frontend absents.** Aucun test sur les composants ni de bout en bout ; les vérifications se font à la main. Commencer par un parcours Playwright : connexion, partie solo, partie à deux.
- **`package-lock.json` ignoré par git.** Les builds frontend ne sont pas reproductibles ; versionner le fichier et passer la CI à `npm ci`.
- **5 modèles Pydantic en `class Config`**, à passer en `model_config` avant Pydantic v3.
- **Gros fichiers** à découper (voir section précédente).

### 4. À vérifier en conditions réelles

- Les annonces avec notification envoyées à tous les joueurs : temps d'envoi et coût Firebase quand le nombre de joueurs grandira.
- Le lot A4 sur Railway : migration `0016` appliquée, puis une annonce test reçue sur un téléphone.

### 5. Questions ouvertes

- Le dépôt `scrabble_mobile` (Expo) est-il archivé ? L'app Android passe désormais par Capacitor.
- Des conditions d'utilisation existent-elles à côté de la politique de confidentialité ? Elles deviennent nécessaires avec la vente d'abonnements.

## Prochaines étapes recommandées

Ordre proposé : rendre la production observable avant d'y ajouter de l'argent.

1. Fusionner le lot A4, puis vérifier la migration `0016` et une annonce test sur téléphone.
2. Brancher un suivi d'erreurs (backend et frontend) et confirmer les sauvegardes PostgreSQL.
3. Versionner `package-lock.json`, passer la CI à `npm ci` et migrer les 5 modèles Pydantic : un petit lot de nettoyage.
4. Ajouter un premier parcours Playwright en CI : connexion, partie solo, partie à deux.
5. Intégrer Stripe aux abonnements, avec des conditions d'utilisation publiées.
6. Sortir l'état en mémoire vers Redis quand une deuxième instance devient nécessaire.
7. Ensuite seulement : alliances et batailles entre alliances, déjà envisagées pour une version future.
