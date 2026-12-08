// Service worker de verdade: guarda os arquivos do app e, sem rede, o app abre com eles e com a cópia da coleção.
import { readFileSync } from 'node:fs';
import { expect, game, test as base, titles } from './helpers.mjs';

const MOCK = readFileSync(new URL('./fixtures/mock-supabase.js', import.meta.url), 'utf8');

// As rotas ficam no contexto (não na página) para valerem também para os pedidos do service worker.
const test = base.extend({
  serviceWorkers: 'allow',
  context: async ({ context }, use) => {
    const external = [];
    await context.route(/^https:\/\/cdn\.jsdelivr\.net\//, (route) => route.fulfill({ contentType: 'text/javascript', body: MOCK }));
    await context.route((url) => url.pathname === '/' || url.pathname === '/index.html', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/ integrity="[^"]*"/, '') });
    });
    // Capas: o service worker busca com CORS, então a resposta simulada libera a origem.
    await context.route(/^https:\/\/images\.igdb\.com\//, (route) => route.fulfill({
      contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374"><rect width="264" height="374" fill="#345"/></svg>',
    }));
    // Nada pode ir para o Supabase de verdade.
    await context.route(/supabase\.co/, (route) => { external.push(route.request().url()); return route.abort(); });
    await use(context);
    expect(external).toEqual([]);
  },
});

test('guarda os arquivos do app e abre sem rede', async ({ page, context }) => {
  await page.goto('/#colecao');
  await expect(page.locator('#save-status')).toHaveText(/sincronizada/);
  const before = await titles(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => (await (await caches.open('rey-app-v1')).keys()).map((r) => new URL(r.url).pathname));
  expect(cached).toEqual(expect.arrayContaining(['/', '/index.html', '/styles.css', '/js/main.js', '/fonts/dm-sans-latin.woff2']));

  // Com rede e o service worker no controle (inclusive a biblioteca do Supabase, que ele busca no CDN),
  // o app continua usando o banco, e não a cópia só para leitura.
  await page.reload();
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect(page.locator('#save-status')).toHaveText(/sincronizada/);

  // Sem rede: os arquivos vêm do service worker; o banco não responde e o app usa a cópia salva.
  await context.setOffline(true);
  await page.addInitScript(() => { window.MOCK_OFFLINE = true; });
  await page.reload();
  await expect(page.locator('#save-status')).toHaveText(/^Sem conexão: cópia de/);
  expect(await titles(page)).toEqual(before);
  expect(await page.evaluate(() => document.fonts.check('12px Manrope'))).toBe(true);
});

test('guarda as capas já vistas e as mostra sem rede', async ({ page, context }) => {
  await page.addInitScript((games) => { window.MOCK_GAMES = games; }, [game('a', 'Elden Ring', 'PlayStation 5', { coverImage: 'capa1' })]);
  await page.goto('/#colecao');
  await expect(page.locator('#save-status')).toHaveText(/sincronizada/);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Com o service worker no controle, a capa passa por ele e fica guardada.
  await page.reload();
  const cover = page.locator('#collection-grid .game-cover-image');
  await expect.poll(() => cover.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('rey-covers-v1')).keys()).length)).toBe(1);

  await context.setOffline(true);
  await page.addInitScript(() => { window.MOCK_OFFLINE = true; });
  await page.reload();
  await expect(page.locator('#save-status')).toHaveText(/^Sem conexão: cópia de/);
  await expect.poll(() => cover.evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
});
