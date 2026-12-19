# Support technique

Les joueurs (et les invités, pour un problème de connexion) écrivent depuis
**Support** (`#/support`, lien dans le menu du compte et sur la page de connexion).

## Circuit d'une demande

1. Le joueur choisit une catégorie, un sujet et décrit le problème.
   Un invité laisse son courriel (et reçoit un accusé de réception).
2. La demande arrive :
   - dans le **dashboard admin › Support technique** (`#/admin/support`), avec une
     pastille du nombre de demandes non lues ;
   - **par courriel** à `SUPPORT_EMAIL` (sinon aux adresses d'`ADMIN_EMAILS`).
     « Répondre à » pointe vers le joueur : on peut lui répondre directement
     depuis sa boîte.
3. L'admin répond depuis le dashboard (« Envoyer » ou « Envoyer et résoudre »).
   Le joueur est prévenu dans l'appli (cloche + notification push) **et par courriel**.
4. Le joueur peut relancer depuis `#/support` (la demande se rouvre et la boîte
   du support reçoit un nouveau courriel) ou la marquer comme résolue.

Statuts : **En attente** (à l'équipe de répondre) → **Répondue** (au joueur) → **Résolue**.
Les réponses et changements de statut figurent au journal des administrateurs.

## Configurer l'envoi de courriels (Railway)

Sans configuration, rien n'est envoyé ; le dashboard le signale. Deux options :

| Variable | Valeur |
|---|---|
| `RESEND_API_KEY` | Clé API [Resend](https://resend.com) (`re_…`) — **recommandé** : Railway bloque le SMTP sortant sur les offres Trial et Hobby |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Ou un serveur SMTP (port 465 = SSL, sinon STARTTLS) |
| `MAIL_FROM` | Expéditeur, ex. `Verbatile <support@mondomaine.com>` (domaine vérifié chez Resend) |
| `SUPPORT_EMAIL` | Boîte qui reçoit les demandes (vide = `ADMIN_EMAILS`) |

Sans `MAIL_FROM`, Resend utilise `onboarding@resend.dev`, qui n'envoie qu'à
l'adresse du compte Resend : suffisant pour tester, pas pour répondre aux joueurs.

## Base de données

Migration `0018_support` (tables `support_tickets`, `support_messages`).
Supprimer un compte supprime ses demandes. Anti-abus : 5 nouvelles demandes par
heure (par compte ou par IP), 5 demandes en cours au plus par joueur.
