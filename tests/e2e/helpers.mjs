// Base dos testes E2E: a página abre com o Supabase simulado (fixtures/mock-supabase.js), sem rede externa,
// e o teste falha se aparecer erro no console, erro de JavaScript ou um confirm/alert inesperado.
import { readFileSync } from 'node:fs';
import { expect, test as base } from '@playwright/test';

const MOCK = readFileSync(new URL('./fixtures/mock-supabase.js', import.meta.url), 'utf8');
const COVER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="374"><rect width="264" height="374" fill="#345"/></svg>';

export const test = base.extend({
  // Erros do console que o teste espera (expressões regulares).
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error' && !allowedErrors.some((pattern) => pattern.test(message.text()))) errors.push(message.text());
    });
    page.on('dialog', (dialog) => {
      errors.push(`janela inesperada: ${dialog.message()}`);
      dialog.dismiss();
    });
    await page.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ contentType: 'text/javascript', body: MOCK }));
    await page.route('https://images.igdb.com/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: COVER_SVG }));
    await page.route('https://cdn.thegamesdb.net/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: COVER_SVG }));
    await page.route('https://cdn2.steamgriddb.com/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: COVER_SVG }));
    // O index.html fixa o hash (integrity) da biblioteca do CDN; sem tirá-lo, o navegador recusaria o simulado.
    await page.route((url) => url.pathname === '/' || url.pathname === '/index.html', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/ integrity="[^"]*"/, '') });
    });
    await use(page);
    expect(errors, 'erros no console da página').toEqual([]);
  },
});
export { expect };

// Abre o app numa tela e espera a coleção carregar. games substitui a coleção inicial do banco simulado.
export async function openApp(page, view = 'colecao', { games } = {}) {
  if (games) await page.addInitScript((list) => { window.MOCK_GAMES = list; }, games);
  await page.goto(`/#${view}`);
  await expect(page.locator('#save-status')).toHaveText(/sincronizada/);
}

// Jogo no formato gravado no banco.
export const game = (id, title, platform, extra = {}) => ({
  id, title, platform, genre: '', status: 'Quero jogar', rating: '', price: 0, date: '', notes: '', wishlist: false,
  addedAt: 1, updatedAt: 1, cover: 0, igdbId: null, coverImage: null, ...extra,
});

export const remoteGames = (page) => page.evaluate(() => window.MOCK_REMOTE_GAMES());
export const remoteGame = async (page, id) => (await remoteGames(page)).find((g) => g.id === id);
export const titles = (page, grid = '#collection-grid') => page.locator(`${grid} .game-title`).allTextContents();

// Simula a volta para a aba (o app busca alterações de outros dispositivos).
export const backToTab = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
});

// Clica no cartão de um jogo (abre a edição).
export const openCard = (page, id, grid = '#collection-grid') => page.click(`${grid} .game-card[data-id="${id}"]`);

// Abre o perfil e usa uma das ferramentas da coleção (export, import ou covers).
export async function useTool(page, tool) {
  await page.click('#account-button');
  await page.click(`#account-dialog [data-tool="${tool}"]`);
}

export async function openManualForm(page) {
  await page.click('#add-game-top');
  await page.click('#manual-entry-button');
}

export const submitForm = (page) => page.click('#manual-dialog-actions [type=submit]');
