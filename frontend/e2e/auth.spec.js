// e2e/auth.spec.js — parcours 1 : inscription, déconnexion, connexion
import { expect, test } from '@playwright/test';
import { newPlayer, prepare, register } from './helpers';

test.beforeEach(async ({ context }) => { await prepare(context); });

// Déconnexion : dans le menu du compte (avatar)
async function logout(page) {
  await page.locator('.acct-btn').click();
  await page.getByRole('button', { name: 'Déconnexion' }).click();
}

test('un joueur crée son compte, se déconnecte puis se reconnecte', async ({ page }) => {
  const player = newPlayer();

  await register(page, player);
  await expect(page.locator('.acct-name')).toHaveText(player.name);

  await logout(page);
  await expect(page).toHaveURL(/#\/login/);

  await page.getByLabel('Adresse email').fill(player.email);
  await page.getByLabel('Mot de passe').fill(player.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page.locator('.acct-btn')).toBeVisible();
  await expect(page.locator('.acct-name')).toHaveText(player.name);
});

test('un mauvais mot de passe est refusé', async ({ page }) => {
  const player = newPlayer();
  await register(page, player);
  await logout(page);

  await page.getByLabel('Adresse email').fill(player.email);
  await page.getByLabel('Mot de passe').fill('pas-le-bon');
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page.locator('.acct-btn')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/login/);
});
