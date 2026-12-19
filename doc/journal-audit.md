# Journal d'audit

Le Journal du tableau de bord (`#/admin/journal`) a deux onglets :

- **Administrateurs** : ce que font les administrateurs (table `admin_actions`, inchangée).
- **Audit** (`#/admin/journal/audit`) : ce que font les joueurs et le système (table `audit_events`).

La fiche d'un joueur montre aussi son « Activité dans l'appli » (ses actions et celles qui le visent).

## Ce qui est enregistré

| Catégorie | Action | Quand |
| --- | --- | --- |
| Compte | `account.register` | création d'un compte |
| | `account.login` | ouverture de session (au plus une ligne par heure et par joueur) |
| | `account.profile` | profil modifié (noms des champs, ancien et nouveau pseudo) |
| | `account.privacy` | réglages de confidentialité modifiés |
| | `account.export` | export de ses données |
| | `account.delete` | suppression du compte (seulement l'ancien numéro, sans IP) |
| Sécurité | `security.disabled_account` | un compte désactivé tente d'utiliser l'appli (1 ligne / 15 min) |
| | `security.rate_limited` | trop de tentatives de connexion d'une même IP (1 ligne / 10 min) |
| | `security.admin_from_config` | rôle d'administrateur donné par `ADMIN_EMAILS` |
| | `security.webhook_rejected` | webhook Stripe à la signature invalide (1 ligne / min) |
| Paiements | `billing.purchase`, `billing.refund` | paiement ou remboursement Stripe |
| | `billing.subscription` | statut d'abonnement changé (ou résiliation programmée) |
| | `billing.unlock` | palette débloquée avec des crédits |
| Parties | `game.room_create`, `game.resign`, `game.claim_win` | salle multijoueur créée, abandon, victoire réclamée |
| Support | `support.ticket` | nouvelle demande (joueur ou invité) |
| Messagerie | `chat.report` | message signalé |

Les mouvements de crédits restent dans le grand livre (`credit_transactions`), sans doublon ici.

## Fonctionnement

- `audit.record(db, "categorie.action", actor=user, …)` met la ligne en attente ; `get_db` l'écrit
  **après** la validation de la requête, dans une session à part. Une requête annulée ne laisse
  pas de trace (sauf `keep_on_error=True`, pour les tentatives refusées), et un journal en panne
  ne fait jamais échouer l'action du joueur.
- IP (premier `X-Forwarded-For`) et navigateur viennent du middleware `AuditContextMiddleware`.
- API admin : `GET /api/v2/admin/audit?category=&user_id=&before_id=&limit=` et
  `GET /api/v2/admin/audit/summary` (nombres des dernières 24 h).

## Vie privée (Loi 25)

- Rétention : `AUDIT_RETENTION_DAYS` (180 jours par défaut), purge automatique toutes les 6 h.
- Suppression de compte : IP et navigateur des lignes du joueur effacés dans la même transaction.
- Export des données : les lignes du joueur figurent sous `activity_log`.
- À mentionner dans la politique de confidentialité : journal de sécurité (IP, navigateur),
  conservé 180 jours.

## Mise en production

Migration `0019_audit` (appliquée par la commande de démarrage Railway). Aucune variable obligatoire.
