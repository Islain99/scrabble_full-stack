# Paiements Stripe : mise en place

La boutique (`#/shop`) vend des abonnements (mensuels ou annuels) et des packs de
crédits. Le paiement se fait sur la page sécurisée de Stripe (Checkout) ; la
gestion de l'abonnement (carte, changement de niveau, factures, résiliation) se
fait dans le portail client de Stripe. Sans `STRIPE_SECRET_KEY`, la boutique
reste fermée et rien ne change pour les joueurs.

Les crédits et le niveau sont versés par le serveur quand Stripe confirme le
paiement, jamais sur la foi du navigateur :

- **Au retour de Stripe**, la page de confirmation appelle
  `GET /api/v2/billing/checkout/{session}` : le serveur relit la session chez Stripe
  et verse tout de suite les crédits et le niveau. Le joueur voit chaque étape.
- **Le webhook** reste indispensable pour ce qui arrive sans le joueur :
  renouvellements, résiliations, paiements différés, remboursements.
- Les deux chemins utilisent les mêmes références Stripe : rien n'est jamais versé
  deux fois, quel que soit l'ordre d'arrivée.
- **Rattrapage** : « Mes achats → Actualiser depuis Stripe » (joueur) et la fiche
  joueur → « Rattraper ses achats Stripe » (admin) relisent chez Stripe
  l'abonnement, les factures et les packs payés, et versent ce qui manque.

Dashboard admin → **Paiements** vérifie toute la configuration ci-dessous et dit
quoi corriger.

Commencer en **mode test**, et ne passer en mode réel qu'après les vérifications
de la section 5.

## 1. Produits et prix (Stripe → Catalogue de produits)

| À créer | Type de prix | Exemple |
| --- | --- | --- |
| Un produit par niveau vendu (« Or », « Diamant »…) | Récurrent, mensuel et/ou annuel, en CAD | Or : 4,99 $/mois et 49,99 $/an |
| Un produit par pack de crédits | Paiement unique, en CAD | 500 crédits : 2,99 $ |

Noter l'identifiant de chaque prix (`price_…`). Les deux prix d'un niveau
(mensuel et annuel) vont dans **le même produit** : produit → Tarification →
« + Ajouter un autre prix ». L'admin refuse un prix collé dans le mauvais champ
(annuel dans « mensuel », récurrent dans un pack…).

## 2. Portail client (Stripe → Paramètres → Billing → Portail client)

- Autoriser : mise à jour du moyen de paiement, historique des factures, résiliation
  (**à la fin de la période de facturation**).
- Changement d'abonnement : ajouter les produits des niveaux, avec leurs prix
  mensuels et annuels, pour que le joueur puisse passer d'un niveau à l'autre.
- Lien vers les conditions : `https://<site>/#/terms` ; confidentialité : `https://<site>/#/privacy`.

## 3. Webhook (Stripe → Développeurs → Webhooks)

- URL : `https://<domaine de l'API>/api/v2/billing/webhook`
- Événements :
  - `checkout.session.completed`
  - `checkout.session.async_payment_succeeded`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `customer.subscription.paused`
  - `customer.subscription.resumed`
  - `invoice.paid`
  - `charge.refunded`
- Charge utile : **instantané** (snapshot), pas « légère » (thin).
- Noter le secret de signature (`whsec_…`). Chaque webhook a son propre secret, et
  le mode test et le mode réel aussi. Plusieurs secrets peuvent être donnés,
  séparés par des virgules (ex. le webhook du dashboard et celui de la Stripe CLI).

## 4. Variables d'environnement

| Où | Variable | Valeur |
| --- | --- | --- |
| Railway | `STRIPE_SECRET_KEY` | `sk_test_…` (puis `sk_live_…`) |
| Railway | `STRIPE_WEBHOOK_SECRET` | `whsec_…` du webhook ci-dessus |
| Railway | `PUBLIC_APP_URL` | Adresse du site, ex. `https://kpigportfolio.dev` |
| Railway | `STRIPE_AUTOMATIC_TAX` | `true` seulement si Stripe Tax est activé (facultatif) |
| Vercel | `VITE_LEGAL_NAME` | Nom du vendeur affiché dans les CGU |
| Vercel | `VITE_PUBLIC_SITE_URL` | Adresse du site, montrée dans l'app Android |

Puis dans le dashboard admin :
- **Abonnements** : pour chaque niveau vendu, coller les prix mensuel et annuel et
  le nombre de crédits versés par mois payé.
- **Crédits → Packs de crédits vendus** : créer un pack par prix unique (crédits + `price_…`).

## 5. Tester (mode test)

1. Boutique → cocher les conditions → « S'abonner » → carte `4242 4242 4242 4242`,
   date future, n'importe quel CVC. Au retour, le badge et les crédits du mois
   apparaissent en quelques secondes.
2. « Gérer mon abonnement » → résilier : la boutique affiche « Résilié : avantages
   jusqu'au … ». À la fin de la période (ou en annulant tout de suite depuis
   Stripe), le niveau disparaît.
3. Acheter un pack : les crédits arrivent ; rembourser le paiement depuis Stripe :
   les crédits du pack sont retirés du solde.
4. Carte refusée : `4000 0000 0000 0002` ; paiement en échec au renouvellement :
   `4000 0000 0000 0341`.

En local, `stripe listen --forward-to localhost:8000/api/v2/billing/webhook`
(Stripe CLI) envoie les événements au backend et affiche le `whsec_…` à utiliser.

## 6. Dépannage

| Symptôme | Cause probable | Où regarder |
| --- | --- | --- |
| Paiement accepté, rien au retour | `PUBLIC_APP_URL` faux : le retour n'arrive pas sur le site | Admin → Paiements, « Adresse de retour » |
| Crédits du retour OK, mais pas les renouvellements ni les résiliations | Webhook absent, mauvaise adresse ou mauvais secret | Admin → Paiements ; Stripe → Webhooks → Tentatives |
| Webhook en 400 | `STRIPE_WEBHOOK_SECRET` d'un autre webhook ou de l'autre mode | Journaux Railway : « signature invalide » |
| Webhook en 404/405 | Adresse du site web au lieu de celle de l'API | L'adresse à copier est dans Admin → Paiements |
| Webhook en 503 | `STRIPE_WEBHOOK_SECRET` vide | Variables Railway |
| Un niveau sans prix mensuel ou annuel dans la boutique | Prix introuvable avec la clé (mode test/réel), archivé, ou non mensuel/annuel | Admin → Paiements, ligne des prix |

Un achat manqué se rattrape sans risque de double versement : « Actualiser depuis
Stripe » dans Mes achats, ou depuis la fiche du joueur.

## 7. Règles à connaître

- **Android (Capacitor)** : les achats sont masqués dans l'app (Google Play exige
  son propre système de paiement pour les biens numériques). Un abonnement
  acheté sur le site est reconnu dans l'app. Google Play Billing : lot futur.
- **Admin et abonnés payants** : un niveau payé ne s'attribue ni ne se retire à
  la main ; le changer ou le rembourser se fait dans Stripe. Un niveau payé ne
  se supprime pas tant que des joueurs le paient.
- **Suppression de compte** : l'abonnement Stripe est résilié immédiatement.
- **Conditions d'utilisation** : `frontend/src/i18n/terms.js`. Changer le texte de
  façon importante = changer `TERMS_VERSION` à la fois dans `terms.js` et dans
  `backend/app/billing/service.py` : chaque joueur devra réaccepter avant son
  prochain achat. À faire relire par un juriste avant l'ouverture des ventes.
- **Taxes** : sous 30 000 $ de ventes sur quatre trimestres, l'inscription aux
  fichiers de la TPS/TVQ n'est pas obligatoire au Canada. Au-delà, ou pour vendre à
  l'étranger, activer Stripe Tax (`STRIPE_AUTOMATIC_TAX=true`) après inscription.
