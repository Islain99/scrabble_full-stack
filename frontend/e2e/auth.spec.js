// e2e/auth.spec.js — parcours 1 : inscription, déconnexion, connexion
import { expect, test } from '@playwright/test';
import { newPlayer, prepare, register } from './helpers';

test.beforeEach(async ({ context }) => { await prepare(context); });

test('un joueur crée son compte, se déconnecte puis se reconnecte', async ({ page }) => {
  const player = newPlayer();

  await register(page, player);
  await expect(page.locator('.app-nav-username')).toHaveText(player.name);

  await page.getByRole('button', { name: 'Déconnexion' }).click();
  await expect(page).toHaveURL(/#\/login/);

  await page.getByLabel('Adresse email').fill(player.email);
  await page.getByLabel('Mot de passe').fill(player.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page.getByRole('button', { name: 'Déconnexion' })).toBeVisible();
  await expect(page.locator('.app-nav-username')).toHaveText(player.name);
});

test('un mauvais mot de passe est refusé', async ({ page }) => {
  const player = newPlayer();
  await register(page, player);
  await page.getByRole('button', { name: 'Déconnexion' }).click();

  await page.getByLabel('Adresse email').fill(player.email);
  await page.getByLabel('Mot de passe').fill('pas-le-bon');
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page.getByRole('button', { name: 'Déconnexion' })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/login/);
});
