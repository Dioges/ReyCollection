// Tela de celular: menu lateral e cadastro.
import { expect, openApp, openManualForm, remoteGames, submitForm, test } from './helpers.mjs';

test('o menu lateral abre, troca de tela e fecha', async ({ page }) => {
  await openApp(page, 'inicio');
  await expect(page.locator('#menu-toggle')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toBeInViewport();
  await page.click('#menu-toggle');
  await expect(page.locator('#sidebar')).toBeInViewport();
  await page.click('#sidebar [data-view="wishlist"]');
  await expect(page.locator('#view-wishlist')).toBeVisible();
  await expect(page.locator('#sidebar')).not.toBeInViewport();
});

test('cadastro pelo celular', async ({ page }) => {
  await openApp(page);
  await openManualForm(page);
  await page.fill('#game-title', 'Jogo no celular');
  await page.selectOption('#game-platform', 'Nintendo Switch');
  await submitForm(page);
  await expect(page.locator('#toast')).toHaveText('Jogo adicionado à coleção.');
  expect((await remoteGames(page)).some((g) => g.title === 'Jogo no celular')).toBe(true);
  // A página não fica mais larga que a tela.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
