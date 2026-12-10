// e2e/helpers.js — outils partagés des parcours
import { expect } from '@playwright/test';

let counter = 0;

/** Identifiants uniques : chaque test crée ses propres comptes. */
export function newPlayer(prefix = 'joueur') {
  counter += 1;
  const id = `${Date.now().toString(36)}${counter}`;
  return {
    name: `${prefix}${id}`.slice(0, 32),
    email: `${prefix}.${id}@e2e.test`,
    password: 'motdepasse-e2e',
  };
}

/**
 * Interface en français et tutoriel déjà vu : sans cela, le tutoriel
 * s'ouvre au premier passage et masque l'écran de jeu.
 */
export async function prepare(context) {
  await context.addInitScript(() => {
    localStorage.setItem('scrabble-language', 'fr');
    localStorage.setItem('scrabble-tutorial-seen', '1');
  });
}

/** Crée un compte par le formulaire d'inscription et attend l'écran d'accueil. */
export async function register(page, player) {
  await page.goto('/#/register');
  await page.getByLabel('Pseudo').fill(player.name);
  await page.getByLabel('Adresse email').fill(player.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(player.password);
  await page.getByLabel('Confirmer le mot de passe').fill(player.password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('button', { name: 'Déconnexion' })).toBeVisible();
}
