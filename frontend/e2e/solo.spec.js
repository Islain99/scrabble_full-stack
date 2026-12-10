// e2e/solo.spec.js — parcours 2 : partie solo contre l'IA
import { expect, test } from '@playwright/test';
import { newPlayer, prepare, register } from './helpers';

test.beforeEach(async ({ context }) => { await prepare(context); });

test('un joueur lance une partie solo, passe son tour et l\'IA joue', async ({ page }) => {
  await register(page, newPlayer('solo'));

  await page.getByRole('button', { name: /Démarrer la partie/ }).click();

  // Le plateau et le chevalet de 7 lettres apparaissent
  const pass = page.getByRole('button', { name: /Passer/ });
  await expect(pass).toBeEnabled({ timeout: 30_000 });

  // Passer : c'est au tour de l'IA, puis de nouveau au joueur
  await pass.click();
  await expect(pass).toBeEnabled({ timeout: 45_000 });

  // La partie est sauvegardée côté serveur : elle se reprend après rechargement
  await page.reload();
  await expect(page.getByText('Partie en cours')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /Reprendre la partie/ }).click();
  await expect(page.getByRole('button', { name: /Passer/ })).toBeEnabled({ timeout: 30_000 });
});
