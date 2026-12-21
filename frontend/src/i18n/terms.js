// src/i18n/terms.js
//
// Conditions d'utilisation et de vente, en français et en anglais.
// TERMS_VERSION doit rester égale à billing/service.py → TERMS_VERSION : le
// serveur refuse un paiement si le joueur n'a pas accepté la version en vigueur.
// Texte à faire relire par un juriste avant l'ouverture des ventes.
//
// Nom du vendeur : variable VITE_LEGAL_NAME (Vercel) ; contact : VITE_PRIVACY_CONTACT.

export const TERMS_VERSION = '2026-12-19';
export const LEGAL_NAME = import.meta.env.VITE_LEGAL_NAME || '';
export const LEGAL_CONTACT = import.meta.env.VITE_PRIVACY_CONTACT || '';

export const terms = {
  fr: {
    title: "Conditions d'utilisation et de vente",
    updated: 'En vigueur depuis le 19 décembre 2026',
    intro: "Ces conditions encadrent l'utilisation de l'application Verbatile et les achats qu'on peut y faire "
      + "(abonnements et crédits). En créant un compte ou en faisant un achat, vous les acceptez. Elles ne "
      + "retirent aucun droit que vous accorde la loi, notamment la Loi sur la protection du consommateur du Québec.",
    sellerLabel: 'Vendeur et contact',
    sellerFallback: "Le développeur de l'application, joignable depuis la messagerie du jeu ou à l'adresse publiée sur la page du projet.",
    sections: [
      {
        title: 'Le service',
        items: [
          "Le jeu, en solo comme en multijoueur, est actuellement gratuit (voir « Gratuité du service »). Les abonnements et les crédits sont facultatifs.",
          "Nous faisons évoluer l'application : des fonctions peuvent être ajoutées, modifiées ou retirées. Nous visons un service continu, sans pouvoir garantir l'absence de pannes ou d'interruptions.",
          "L'application n'est ni affiliée ni approuvée par les titulaires de la marque Scrabble®, avec laquelle Verbatile n'a aucun lien.",
        ],
      },
      {
        title: 'Gratuité du service',
        items: [
          "Verbatile est actuellement gratuit. Nous pouvons, à notre seule discrétion, rendre le service payant, en tout ou en partie (par exemple un abonnement pour jouer ou des fonctions réservées aux comptes payants).",
          "Avant un tel changement, vous recevez un avis écrit au moins 60 jours (2 mois) avant son entrée en vigueur, dans l'application et par courriel à l'adresse de votre compte. L'avis indique la nature du changement, le prix, la date d'entrée en vigueur et votre droit de le refuser.",
          "Aucun montant ne vous est facturé sans votre accord explicite au moment de l'achat.",
          "Vous pouvez refuser le changement en cessant d'utiliser les fonctions devenues payantes ou en supprimant votre compte, sans frais ni pénalité. Les crédits achetés et les objets déjà débloqués restent acquis tant que votre compte existe.",
        ],
      },
      {
        title: 'Votre compte',
        items: [
          "Vous êtes responsable de l'accès à votre compte. Un compte est personnel et ne se vend ni ne se cède.",
          "Si vous avez moins de 14 ans, un parent ou tuteur doit accepter la création du compte. Si vous avez moins de 18 ans, un achat demande l'accord d'un parent ou tuteur.",
          "Vous pouvez supprimer votre compte à tout moment (Paramètres → Compte et confidentialité).",
        ],
      },
      {
        title: 'Règles de conduite',
        items: [
          "Restez courtois : pas de harcèlement, de menaces, de propos haineux ou sexuels, de publicité ni de partage de renseignements personnels d'autrui.",
          "Pas de triche : programmes d'aide automatique, comptes multiples pour fausser le classement, exploitation volontaire de bogues.",
          "En cas de manquement, nous pouvons supprimer un message, rendre un joueur muet, retirer des crédits obtenus de façon irrégulière ou suspendre le compte. Une suspension pour faute grave ne donne pas droit au remboursement des crédits utilisés.",
        ],
      },
      {
        title: 'Crédits',
        items: [
          "Les crédits sont une monnaie virtuelle du jeu. Ils se gagnent en jouant ou s'achètent en packs, et servent à débloquer des fonctions du jeu (indices, palettes).",
          "Les crédits n'ont aucune valeur monétaire : ils ne s'échangent pas contre de l'argent, ne se transfèrent pas à un autre joueur et ne produisent pas d'intérêts.",
          "Le prix en crédits des fonctions du jeu peut changer. Les objets déjà débloqués restent acquis.",
          "À la suppression du compte, les crédits restants sont perdus.",
        ],
      },
      {
        title: 'Abonnements',
        items: [
          "Un abonnement donne les avantages décrits dans la boutique au moment de l'achat (badge, couleur et crédits versés chaque mois payé).",
          "Il se renouvelle automatiquement à la fin de chaque période (mois ou année) et le prix est prélevé sur votre moyen de paiement, jusqu'à résiliation.",
          "Vous pouvez résilier à tout moment depuis la boutique, bouton « Gérer mon abonnement ». La résiliation prend effet à la fin de la période déjà payée : vous gardez vos avantages jusque-là, sans nouveau prélèvement.",
          "Si nous changeons le prix ou les avantages d'un abonnement, vous recevez un avis au moins 30 jours avant la date du changement. Vous pouvez alors résilier sans frais avant son entrée en vigueur.",
          "Si un paiement échoue, l'abonnement est suspendu après quelques jours ; il reprend dès que le paiement passe.",
        ],
      },
      {
        title: 'Prix et paiement',
        items: [
          "Les prix sont affichés en dollars canadiens, avant les taxes applicables, qui sont indiquées avant le paiement.",
          "Le paiement est traité par Stripe. Nous ne voyons ni ne conservons jamais vos numéros de carte.",
          "Les crédits d'un pack et les avantages d'un abonnement sont versés dès que Stripe confirme le paiement, en général en quelques secondes.",
        ],
      },
      {
        title: 'Remboursements',
        items: [
          "Achat non livré (crédits ou avantages absents) : écrivez-nous, nous corrigeons ou remboursons.",
          "Pack de crédits : remboursable sur demande dans les 14 jours suivant l'achat si aucun crédit du pack n'a été utilisé. Un remboursement retire du solde les crédits du pack.",
          "Abonnement : la résiliation arrête les prélèvements suivants ; la période en cours n'est pas remboursée au prorata, sauf erreur de facturation ou si la loi l'exige.",
          "Ces conditions s'ajoutent aux droits que vous accorde la loi et ne les limitent pas.",
        ],
      },
      {
        title: 'Dictionnaires et définitions',
        items: [
          "Les définitions, exemples et prononciations de la page Dictionnaires viennent du Wiktionnaire, et les fréquences des mots de la base Lexique. Ces données sont diffusées sous licence Creative Commons Attribution – Partage dans les mêmes conditions 4.0 (CC BY-SA 4.0).",
          "Chaque fiche indique sa source et renvoie à sa page d'origine, dont l'historique donne la liste des auteurs.",
          "Les corrections et ajouts apportés à ces données par Verbatile restent sous la même licence CC BY-SA 4.0 : vous pouvez les réutiliser en citant la source et en les partageant aux mêmes conditions.",
          "La liste des mots valides au jeu n'est pas diffusée en entier : la page n'en montre que des extraits (recherche, anagrammes, listes paginées).",
        ],
      },
      {
        title: 'Responsabilité',
        paragraphs: [
          "Nous ne sommes pas responsables des dommages indirects liés à l'utilisation de l'application, dans la mesure où la loi le permet. Cette limite ne s'applique pas à un consommateur lorsque la loi l'interdit, ni en cas de faute intentionnelle ou lourde.",
        ],
      },
      {
        title: 'Modifications de ces conditions',
        paragraphs: [
          "Nous pouvons modifier ces conditions. La date en tête de page indique la version en vigueur. Un changement important vous est annoncé dans l'application avant d'entrer en vigueur ; pour un passage au payant ou un abonnement, les règles d'avis ci-dessus s'appliquent. Un nouvel achat demande d'accepter la version en vigueur.",
        ],
      },
      {
        title: 'Droit applicable',
        paragraphs: [
          "Ces conditions sont régies par les lois du Québec et les lois du Canada qui s'y appliquent. Si vous résidez ailleurs, les règles de protection du consommateur de votre lieu de résidence continuent de s'appliquer lorsqu'elles sont plus favorables.",
        ],
      },
      {
        title: 'Vos renseignements personnels',
        paragraphs: [
          'Leur traitement est décrit dans la politique de confidentialité.',
        ],
      },
    ],
  },

  en: {
    title: 'Terms of use and sale',
    updated: 'Effective December 19, 2026',
    intro: 'These terms govern the use of the Verbatile app and the purchases you can make in it (subscriptions '
      + 'and credits). By creating an account or making a purchase, you accept them. They do not remove any right '
      + 'the law gives you, including under Québec\'s Consumer Protection Act.',
    sellerLabel: 'Seller and contact',
    sellerFallback: "The app's developer, reachable through the in-game messaging or at the address published on the project page.",
    sections: [
      {
        title: 'The service',
        items: [
          'The game, solo and multiplayer, is currently free (see “Free service”). Subscriptions and credits are optional.',
          'We keep improving the app: features may be added, changed or removed. We aim for a continuous service but cannot guarantee it will be free of outages or interruptions.',
          'The app is not affiliated with or endorsed by the owners of the Scrabble® trademark, which Verbatile has no connection with.',
        ],
      },
      {
        title: 'Free service',
        items: [
          "Verbatile is currently free. We may, at our sole discretion, make the service paid, in whole or in part (for example a subscription to play, or features reserved for paid accounts).",
          "Before such a change, you receive written notice at least 60 days (2 months) before it takes effect, in the app and by email at your account address. The notice states the nature of the change, the price, the effective date and your right to refuse it.",
          "No amount is charged to you without your explicit consent at the time of purchase.",
          "You can refuse the change by no longer using the features that became paid or by deleting your account, at no cost or penalty. Purchased credits and items already unlocked remain yours for as long as your account exists.",
        ],
      },
      {
        title: 'Your account',
        items: [
          'You are responsible for access to your account. An account is personal and cannot be sold or transferred.',
          'If you are under 14, a parent or guardian must agree to the account being created. If you are under 18, purchases require the agreement of a parent or guardian.',
          'You can delete your account at any time (Settings → Account & privacy).',
        ],
      },
      {
        title: 'Code of conduct',
        items: [
          "Be polite: no harassment, threats, hateful or sexual content, advertising, or sharing other people's personal information.",
          'No cheating: automated helper programs, multiple accounts to skew the leaderboard, deliberate use of bugs.',
          'If these rules are broken, we may delete a message, mute a player, remove credits obtained irregularly, or suspend the account. A suspension for serious misconduct does not entitle you to a refund of credits used.',
        ],
      },
      {
        title: 'Credits',
        items: [
          'Credits are a virtual in-game currency. They are earned by playing or bought in packs, and unlock game features (hints, palettes).',
          'Credits have no monetary value: they cannot be exchanged for money, transferred to another player, or earn interest.',
          'The credit price of game features may change. Items already unlocked remain yours.',
          'When an account is deleted, remaining credits are lost.',
        ],
      },
      {
        title: 'Subscriptions',
        items: [
          'A subscription gives the benefits described in the shop at the time of purchase (badge, color, and credits for each paid month).',
          'It renews automatically at the end of each period (month or year) and the price is charged to your payment method until you cancel.',
          'You can cancel at any time from the shop, "Manage my subscription" button. Cancellation takes effect at the end of the period already paid: you keep your benefits until then, with no further charge.',
          'If we change the price or benefits of a subscription, you will be notified at least 30 days before the change. You may then cancel at no cost before it takes effect.',
          'If a payment fails, the subscription is suspended after a few days; it resumes as soon as the payment goes through.',
        ],
      },
      {
        title: 'Prices and payment',
        items: [
          'Prices are shown in Canadian dollars, before applicable taxes, which are shown before payment.',
          'Payment is processed by Stripe. We never see or store your card numbers.',
          'Pack credits and subscription benefits are delivered as soon as Stripe confirms the payment, usually within seconds.',
        ],
      },
      {
        title: 'Refunds',
        items: [
          'Purchase not delivered (credits or benefits missing): write to us and we will fix it or refund you.',
          'Credit pack: refundable on request within 14 days of purchase if none of the pack credits have been used. A refund removes the pack credits from your balance.',
          'Subscription: cancelling stops future charges; the current period is not refunded pro rata, except for a billing error or where required by law.',
          'These terms add to the rights the law gives you and do not limit them.',
        ],
      },
      {
        title: 'Dictionaries and definitions',
        items: [
          "The definitions, examples and pronunciations on the Dictionaries page come from Wiktionnaire (the French Wiktionary), and word frequencies from the Lexique database. This data is distributed under the Creative Commons Attribution-ShareAlike 4.0 license (CC BY-SA 4.0).",
          "Each entry shows its source and links to its original page, whose history lists the authors.",
          "Corrections and additions Verbatile makes to this data stay under the same CC BY-SA 4.0 license: you may reuse them if you credit the source and share them under the same terms.",
          "The list of valid game words is not published in full: the page only shows extracts of it (search, anagrams, paginated lists).",
        ],
      },
      {
        title: 'Liability',
        paragraphs: [
          'To the extent permitted by law, we are not liable for indirect damages related to the use of the app. This limit does not apply to a consumer where the law prohibits it, nor in case of intentional or gross fault.',
        ],
      },
      {
        title: 'Changes to these terms',
        paragraphs: [
          'We may change these terms. The date at the top shows the version in force. A significant change is announced in the app before it takes effect; for a move to paid service or for subscriptions, the notice rules above apply. A new purchase requires accepting the version in force.',
        ],
      },
      {
        title: 'Governing law',
        paragraphs: [
          'These terms are governed by the laws of Québec and the federal laws of Canada that apply there. If you live elsewhere, the consumer protection rules of your place of residence still apply where they are more favourable.',
        ],
      },
      {
        title: 'Your personal information',
        paragraphs: [
          'How it is handled is described in the privacy policy.',
        ],
      },
    ],
  },
};
