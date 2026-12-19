# Monétisation (dashboard › Monétisation)

L'administrateur ouvre ou ferme la boutique. Réglage gardé dans `app_config`
(clé `monetization`, voir `backend/app/billing/monetization.py`). Sans réglage
en base : boutique ouverte, comme avant.

## Boutique fermée (monétisation désactivée)

- `GET /billing/offers` renvoie `enabled: false, monetization: false`, sans niveaux ni packs.
- `POST /billing/checkout` répond 403.
- `GET /config` porte `monetization` ; le client remplace « Boutique » par
  « Faire un don » (`#/donate`, `pages/DonatePage.jsx`). `#/shop` et `#/donate`
  mènent tous deux à la bonne page.
- Don : `POST /billing/donate {amount}` (cents, 1 $ à 500 $) ouvre Stripe Checkout
  (`submit_type: donate`, prix ad hoc, sans crédits). Enregistré dans `purchases`
  avec `kind = "donation"` (webhook, retour de Stripe ou rattrapage).
- Montants suggérés, message FR / EN et lien de don externe (https) se règlent
  dans le dashboard.
- Les abonnements payés avant la fermeture continuent chez Stripe : la page Don
  garde « Gérer mon abonnement » et le dashboard affiche combien il en reste.

## Remise au niveau gratuit (mode test Stripe)

`POST /billing/admin/monetization/reset-tiers {confirm: "GRATUIT", forget_customers}`
— refusé (409) si la clé Stripe n'est pas une clé de test. Retire le niveau de
tous les comptes (payés et offerts), résilie leurs abonnements de test chez
Stripe et, au choix, oublie les clients Stripe de test. Crédits et historique
des achats inchangés. Journal : `billing.reset_tiers`.

## Mention de gratuité

Verbatile est gratuit, mais pourra devenir payant (en tout ou en partie) à la discrétion de l'exploitant.
Promesse faite aux joueurs : **avis écrit au moins 60 jours (2 mois) avant**, dans l'application et par
courriel, avec la nature du changement, le prix, la date et le droit de refuser ; rien n'est facturé sans
accord explicite ; crédits et objets déjà obtenus restent acquis.

- Minimum légal au Québec : 30 jours (Loi sur la protection du consommateur, art. 11.2, modification
  unilatérale d'un contrat de consommation). On promet le double.
- Où la mention apparaît : CGU (section « Gratuité du service », `frontend/src/i18n/terms.js`, version
  2026-12-19), page Don (`components/legal/FreeNotice.jsx`), FAQ de la page Support
  (`components/support/SupportFaq.jsx`), inscription et pied de la boutique (version courte).
- Pour passer au payant : publier une annonce (bandeau + notification) et envoyer le courriel au moins
  60 jours avant la date, puis mettre à jour les CGU.
