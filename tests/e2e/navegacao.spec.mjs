// Telas, filtros e tema.
import { expect, game, openApp, test, titles } from './helpers.mjs';

test('as três telas abrem e o endereço acompanha a tela', async ({ page }) => {
  await openApp(page, 'inicio');
  await expect(page.locator('#view-inicio')).toBeVisible();
  await expect(page.locator('#recent-grid .game-card')).toHaveCount(5);
  await page.click('[data-view="colecao"]');
  await expect(page.locator('#view-colecao')).toBeVisible();
  await expect(page).toHaveURL(/#colecao$/);
  await expect(page.locator('#collection-grid .game-card')).toHaveCount(7);
  await page.click('[data-view="wishlist"]');
  await expect(page.locator('#wishlist-grid .game-card')).toHaveCount(2);
  await page.goBack();
  await expect(page.locator('#view-colecao')).toBeVisible();
});

test('busca, filtro por plataforma e ordenação', async ({ page }) => {
  await openApp(page);
  await page.fill('#search-input', 'zelda');
  expect(await titles(page)).toEqual(expect.arrayContaining(['The Legend of Zelda: Tears of the Kingdom', 'Zelda: A Link Between Worlds']));
  expect(await titles(page)).toHaveLength(2);
  await page.fill('#search-input', '');
  await page.selectOption('#collection-platform-filter', 'PC');
  expect(await titles(page)).toEqual(['Hades']);
  await page.selectOption('#collection-platform-filter', '');
  await page.selectOption('#sort-select', 'title');
  const sorted = await titles(page);
  expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b, 'pt-BR')));
});

test('o tema escuro fica salvo', async ({ page }) => {
  await openApp(page);
  // O navegador dos testes usa o tema claro do sistema.
  await expect(page.locator('body')).not.toHaveClass(/\bdark\b/);
  await page.click('#theme-toggle');
  await expect(page.locator('body')).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator('#save-status')).toHaveText(/sincronizada/);
  await expect(page.locator('body')).toHaveClass(/\bdark\b/);
});

test('as fontes vêm do próprio site, sem o Google Fonts', async ({ page }) => {
  const external = [];
  page.on('request', (request) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) external.push(request.url());
  });
  await openApp(page, 'inicio');
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')));
  expect(new Set(loaded)).toEqual(new Set(['DM Sans', 'Manrope']));
  expect(external).toEqual([]);
});

test('filtro por mídia: só físicos ou só digitais', async ({ page }) => {
  await openApp(page, 'colecao', { games: [
    game('a', 'Bloodborne', 'PlayStation 4'),
    game('b', 'Hades', 'Nintendo Switch', { digital: true }),
    game('c', 'Halo', 'Xbox'),
  ] });
  const sorted = async () => (await titles(page)).sort();
  expect(await sorted()).toEqual(['Bloodborne', 'Hades', 'Halo']);
  await page.selectOption('#media-filter', 'digital');
  expect(await sorted()).toEqual(['Hades']);
  await page.selectOption('#media-filter', 'fisico');
  expect(await sorted()).toEqual(['Bloodborne', 'Halo']);
  await expect(page.locator('#collection-count')).toHaveText('2');
});

test('a coleção alterna entre grade e lista', async ({ page }) => {
  await openApp(page);
  const grid = page.locator('#collection-grid');
  await expect(grid).not.toHaveClass(/\blist-view\b/);
  await page.click('#view-toggle');
  await expect(grid).toHaveClass(/\blist-view\b/);
  await expect(grid.locator('.game-card')).toHaveCount(7);
  await page.click('#view-toggle');
  await expect(grid).not.toHaveClass(/\blist-view\b/);
});

test('Ctrl+K leva para a coleção com a busca em foco', async ({ page }) => {
  await openApp(page, 'inicio');
  await page.keyboard.press('Control+k');
  await expect(page.locator('#view-colecao')).toBeVisible();
  await expect(page.locator('#search-input')).toBeFocused();
});
