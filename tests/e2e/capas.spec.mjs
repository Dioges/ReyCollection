// Capas da IGDB: escolha no formulário e busca em lote (respeitando o limite de pesquisas por minuto).
import { openCard, useTool, expect, game, openApp, remoteGame, remoteGames, submitForm, test } from './helpers.mjs';

// Respostas simuladas da função igdb; window.SEARCHES guarda as pesquisas feitas (texto, plataforma, hora).
function mockIgdb(mode) {
  window.SEARCHES = [];
  const platforms = [{ id: 167, name: 'PlayStation 5' }, { id: 6, name: 'PC (Microsoft Windows)' }, { id: 130, name: 'Nintendo Switch' }, { id: 33, name: 'Game Boy' }];
  window.MOCK_INVOKE = async (body) => {
    if (body.action === 'filters') return { error: null, data: { platforms, genres: [], themes: [] } };
    window.SEARCHES.push({ q: body.q, platform: body.platform, t: Date.now() });
    const failure = (status, payload) => ({ error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => payload } }, data: null });
    // Função igdb antiga: o 429 não diz qual limite foi atingido.
    if (mode === 'limite') return failure(429, { error: 'Limite de pesquisas atingido (20 por minuto e 300 por dia). Tente novamente mais tarde.' });
    if (mode === 'dia') return failure(429, { error: 'Limite de 300 pesquisas por dia atingido. Tente novamente amanhã.', limit: 'day', resetAt: '2026-12-08T13:30:00Z' });
    // A IGDB falha só na pesquisa de Hades.
    if (mode === 'falha' && body.q === 'Hades') return failure(502, { error: 'Não foi possível acessar a IGDB.' });
    const results = {
      'Elden Ring': [
        { id: 11, name: 'Elden Ring', coverImage: 'capaA', platforms: ['PlayStation 5'] },
        { id: 12, name: 'Elden Ring Nightreign', coverImage: 'capaB', platforms: ['PlayStation 5'], first_release_date: 1748476800 },
        { id: 13, name: 'Sem capa', coverImage: null },
      ],
      Hades: [{ id: 21, name: 'Hades II', coverImage: 'capaH', platforms: ['PC (Microsoft Windows)'] }],
    };
    return { error: null, data: { games: results[body.q] || [] } };
  };
}

test.describe('no formulário', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page);
  });

  test('busca pela plataforma do jogo, escolhe uma capa e remove', async ({ page }) => {
    await openCard(page, 'bb');
    await page.click('#cover-search');
    // Só os resultados com capa viram opções.
    await expect(page.locator('.cover-option')).toHaveCount(2);
    expect(await page.evaluate(() => window.SEARCHES.at(-1))).toMatchObject({ q: 'Elden Ring', platform: '167' });
    await page.locator('.cover-option').nth(1).click();
    await expect(page.locator('#cover-preview img')).toHaveAttribute('src', /capaB\.jpg$/);
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'bb')).toMatchObject({ coverImage: 'capaB', igdbId: 12 });
    await expect(page.locator('#collection-grid .game-card[data-id="bb"] .cover-face img')).toHaveAttribute('src', /capaB\.jpg$/);

    await openCard(page, 'bb');
    await page.click('#cover-remove');
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'bb')).toMatchObject({ coverImage: null, igdbId: 12 }); // remover a capa mantém o vínculo com a IGDB
  });
});

test.describe('em lote', () => {
  test('aplica as capas certas, espaça as pesquisas e lista os jogos para escolher', async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page, 'colecao', { games: [
      game('elden', 'Elden Ring', 'PlayStation 5'),
      game('elden-2', 'Elden Ring', 'PlayStation 5', { digital: true }),
      game('hades', 'Hades', 'PC'),
      game('red', 'Pokémon Red', 'Game Boy'),
      game('zelda', 'Zelda', 'Nintendo Switch', { coverImage: 'jatem', igdbId: 5 }),
    ] });
    await useTool(page, 'covers');
    await expect(page.locator('#covers-copy')).toContainText('4 jogos estão sem capa');
    await page.click('#covers-start');
    await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 30000 });
    await expect(page.locator('#covers-count')).toHaveText('Busca concluída: 2 capas aplicadas; 2 jogos para escolher.');
    // As duas cópias de Elden Ring usam a mesma pesquisa; o jogo que já tinha capa não é pesquisado.
    const searches = await page.evaluate(() => window.SEARCHES);
    expect(searches.map((s) => s.q)).toEqual(['Elden Ring', 'Hades', 'Pokémon Red']);
    for (let i = 1; i < searches.length; i++) expect(searches[i].t - searches[i - 1].t).toBeGreaterThanOrEqual(3100);
    const covers = Object.fromEntries((await remoteGames(page)).map((g) => [g.id, g.coverImage]));
    expect(covers).toEqual({ elden: 'capaA', 'elden-2': 'capaA', hades: null, red: null, zelda: 'jatem' });
    await expect(page.locator('#covers-pending strong')).toHaveText(['Hades', 'Pokémon Red']);
    await expect(page.locator('#covers-copy')).toContainText('A busca já passou por todos os jogos sem capa');
    await expect(page.locator('#covers-start')).toBeHidden();

    // Escolher a capa de um pendente abre o formulário já buscando.
    await page.click('[data-cover-pending="hades"]');
    await expect(page.locator('#covers-dialog')).not.toHaveAttribute('open');
    await expect(page.locator('#game-title')).toHaveValue('Hades');
    await expect(page.locator('.cover-option')).toHaveCount(1);
  });

  test.describe('com o limite de pesquisas', () => {
    test.use({ allowedErrors: [/^IGDB Edge Function (429|502)/] });

    test('no limite diário, para na hora e diz quando pode continuar', async ({ page }) => {
      await page.addInitScript(mockIgdb, 'dia');
      await openApp(page);
      await useTool(page, 'covers');
      await page.click('#covers-start');
      await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 3000 });
      await expect(page.locator('#covers-count')).toHaveText(/^Limite de 300 pesquisas por dia atingido\. A busca pode continuar a partir de \d{2}\/\d{2}/);
      await expect(page.locator('#covers-start')).toHaveText('Continuar a busca');
      expect(await page.evaluate(() => window.SEARCHES.length)).toBe(1);
    });

    test('uma falha da IGDB num jogo não interrompe a busca, e ele é pesquisado de novo depois', async ({ page }) => {
      await page.addInitScript(mockIgdb, 'falha');
      await openApp(page, 'colecao', { games: [game('hades', 'Hades', 'PC'), game('elden', 'Elden Ring', 'PlayStation 5')] });
      await useTool(page, 'covers');
      await page.click('#covers-start');
      await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 30000 });
      await expect(page.locator('#covers-count')).toContainText('Busca concluída: 1 capa aplicada; 1 jogo para escolher (1 por falha na pesquisa).');
      expect((await remoteGame(page, 'elden')).coverImage).toBe('capaA');
      // Hades foi tentado duas vezes (com uma nova tentativa) e fica para a próxima busca.
      expect(await page.evaluate(() => window.SEARCHES.filter((s) => s.q === 'Hades').length)).toBe(2);
      await expect(page.locator('#covers-start')).toHaveText('Continuar a busca');
    });

    test('espera o limite passar e para na hora quando pedido', async ({ page }) => {
      await page.addInitScript(mockIgdb, 'limite');
      await openApp(page);
      await useTool(page, 'covers');
      await page.click('#covers-start');
      await expect(page.locator('#covers-count')).toHaveText('Limite de pesquisas por minuto atingido; continuando em 61 s…');
      await page.click('#covers-stop');
      await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 2000 });
      await expect(page.locator('#covers-count')).toHaveText('Busca interrompida: 0 capas aplicadas.');
      await expect(page.locator('#covers-start')).toHaveText('Continuar a busca');
      expect(await page.evaluate(() => window.SEARCHES.length)).toBe(1);
    });
  });
});
