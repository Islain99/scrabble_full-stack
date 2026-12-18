// e2e/multiplayer.spec.js — parcours 3 : partie à deux en temps réel
// Deux navigateurs indépendants ; la synchronisation passe par la base
// temps réel (émulateur), comme en production.
import { expect, test } from '@playwright/test';
import { newPlayer, prepare, register } from './helpers';

test('deux joueurs se retrouvent dans une salle et se passent la main', async ({ browser }) => {
  const host = await browser.newContext();
  const guest = await browser.newContext();
  await prepare(host);
  await prepare(guest);
  const a = await host.newPage();
  const b = await guest.newPage();

  try {
    await register(a, newPlayer('hote'));
    await register(b, newPlayer('invite'));

    // L'hôte crée la salle avec les règles par défaut
    await a.goto('/#/multiplayer');
    await a.getByRole('button', { name: 'Nouvelle partie' }).click();
    await a.getByRole('button', { name: 'Créer la salle' }).click();
    const codeText = await a.getByTestId('room-code').textContent({ timeout: 20_000 });
    const code = (codeText ?? '').replace(/[^A-Z0-9]/gi, '');
    expect(code.length).toBeGreaterThan(0);

    // L'invité saisit le code, voit les règles, puis rejoint
    await b.goto('/#/multiplayer');
    await b.getByPlaceholder('Code de la partie…').fill(code);
    await b.getByRole('button', { name: 'Rejoindre' }).first().click();
    await b.getByRole('dialog').getByRole('button', { name: 'Rejoindre' }).click();

    // La partie démarre des deux côtés : un seul des deux a la main
    // (deux navigateurs : on compte, `locator.or` ne marche que dans une même page)
    // Texte exact : le bandeau animé « À vous de jouer ! » du plateau reprend la phrase
    const turnA = a.getByText('À vous de jouer', { exact: true });
    const turnB = b.getByText('À vous de jouer', { exact: true });
    await expect.poll(async () => (await turnA.count()) + (await turnB.count()), { timeout: 30_000 }).toBe(1);

    const [first, second] = (await turnA.count()) ? [a, b] : [b, a];

    // Le premier joueur passe : la main arrive chez l'autre, en temps réel
    await first.getByRole('button', { name: /Passer/ }).click();
    await expect(second.getByText('À vous de jouer', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(first.getByText('À vous de jouer', { exact: true })).toHaveCount(0);
  } finally {
    await host.close();
    await guest.close();
  }
});
