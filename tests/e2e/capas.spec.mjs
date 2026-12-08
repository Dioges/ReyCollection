// Capas da IGDB: escolha no formulário e busca em lote (respeitando o limite de pesquisas por minuto).
import { openCard, useTool, expect, game, openApp, remoteGame, remoteGames, submitForm, test } from './helpers.mjs';

// Respostas simuladas da função igdb; window.SEARCHES guarda as pesquisas feitas (texto, plataforma, hora).
function mockIgdb(mode) {
  window.SEARCHES = [];
  const platforms = [{ id: 167, name: 'PlayStation 5' }, { id: 6, name: 'PC (Microsoft Windows)' }, { id: 130, name: 'Nintendo Switch' }, { id: 33, name: 'Game Boy' }];
  window.MOCK_INVOKE = async (body) => {
    if (body.action === 'filters') return { error: null, data: { platforms, genres: [], themes: [] } };
    if (body.action === 'covers') {
      window.SEARCHES.push({ ids: body.ids, t: Date.now() });
      // Função igdb antiga, sem a ação de capas por id.
      if (mode === 'sem-ids') return { error: { message: 'Edge Function returned a non-2xx status code', context: { status: 400, json: async () => ({ error: 'Ação inválida.' }) } }, data: null };
      return { error: null, data: { covers: { 77: 'capaVinculada' } } };
    }
    window.SEARCHES.push({ q: body.q, platform: body.platform, versions: body.versions, limit: body.limit, t: Date.now() });
    const failure = (status, payload) => ({ error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => payload } }, data: null });
    // Função igdb antiga: o 429 não diz qual limite foi atingido.
    if (mode === 'limite') return failure(429, { error: 'Limite de pesquisas atingido (20 por minuto e 2.000 por dia). Tente novamente mais tarde.' });
    if (mode === 'dia') return failure(429, { error: 'Limite de 2.000 pesquisas por dia atingido. Tente novamente amanhã.', limit: 'day', resetAt: '2026-12-08T13:30:00Z' });
    // A IGDB falha só na pesquisa de Hades.
    if (mode === 'falha' && body.q === 'Hades') return failure(502, { error: 'Não foi possível acessar a IGDB.' });
    const results = {
      'Elden Ring': [
        { id: 11, name: 'Elden Ring', coverImage: 'capaA', platforms: ['PlayStation 5'] },
        { id: 12, name: 'Elden Ring Nightreign', coverImage: 'capaB', platforms: ['PlayStation 5'], first_release_date: 1748476800 },
        { id: 13, name: 'Sem capa', coverImage: null },
      ],
      Hades: [{ id: 21, name: 'Hades II', coverImage: 'capaH', platforms: ['PC (Microsoft Windows)'] }],
      // Só aparece sem o filtro de plataforma (a IGDB não lista o jogo na plataforma da coleção).
      Okami: body.platform ? [] : [{ id: 31, name: 'Ōkami', coverImage: 'capaO', platforms: ['PlayStation 2'] }],
    };
    return { error: null, data: { games: results[body.q] || [] } };
  };
}

test.describe('no formulário', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page);
  });

  test('busca só pelo nome (todas as plataformas), escolhe uma capa e remove', async ({ page }) => {
    await openCard(page, 'bb');
    await page.click('#cover-search');
    // Só os resultados com capa viram opções.
    await expect(page.locator('.cover-option')).toHaveCount(2);
    // A escolha de capa ignora a plataforma, pede mais resultados e inclui edições e remasters (versões na IGDB).
    expect(await page.evaluate(() => window.SEARCHES.at(-1))).toMatchObject({ q: 'Elden Ring', platform: '', versions: true, limit: 30 });
    await expect(page.locator('#cover-status')).toHaveText('Escolha a capa (2 resultados, de todas as plataformas).');
    // O campo "Buscar de novo" usa outro nome sem mudar o título do jogo; Enter busca em vez de salvar.
    await expect(page.locator('#cover-query')).toHaveValue('Elden Ring');
    await page.fill('#cover-query', 'Hades');
    await page.press('#cover-query', 'Enter');
    await expect(page.locator('.cover-option')).toHaveCount(1);
    expect(await page.evaluate(() => window.SEARCHES.at(-1))).toMatchObject({ q: 'Hades', platform: '' });
    await expect(page.locator('#game-dialog')).toHaveAttribute('open');
    await expect(page.locator('#game-title')).toHaveValue('Elden Ring');
    await page.fill('#cover-query', 'Elden Ring');
    await page.click('#cover-requery');
    await expect(page.locator('.cover-option')).toHaveCount(2);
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

    // Trocar a capa de um jogo já vinculado também mantém o vínculo.
    await openCard(page, 'bb');
    await page.click('#cover-search');
    await page.locator('.cover-option').first().click();
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'bb')).toMatchObject({ coverImage: 'capaA', igdbId: 12 });
  });
});

test.describe('capa de outra fonte', () => {
  const TGDB = 'https://cdn.thegamesdb.net/images/original/boxart/front/9-1.jpg';
  const GAMES = [
    game('ext', 'Hades', 'PC', { coverUrl: TGDB, coverSource: 'tgdb', sources: { tgdb: 9 } }),
    game('sem', 'Elden Ring', 'PlayStation 5'),
  ];

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page, 'colecao', { games: GAMES });
  });

  test('conta como capa: a busca em lote não a substitui', async ({ page }) => {
    await useTool(page, 'covers');
    await expect(page.locator('#covers-copy')).toContainText('1 jogo está sem capa');
  });

  test('editar mantém a capa e os ids; escolher uma capa da IGDB troca só a capa', async ({ page }) => {
    await openCard(page, 'ext');
    await page.fill('#game-notes', 'editado');
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'ext')).toMatchObject({ notes: 'editado', coverUrl: TGDB, coverSource: 'tgdb', sources: { tgdb: 9 } });

    await openCard(page, 'ext');
    await page.click('#cover-search');
    await page.locator('.cover-option').first().click();
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'ext')).toMatchObject({ coverImage: 'capaH', igdbId: 21, coverUrl: null, coverSource: null, sources: { tgdb: 9 } });
  });
});

// A função igdb responde com o TheGamesDB quando a IGDB não tem capa (pesquisa com covers: true).
test.describe('capas do TheGamesDB', () => {
  const SONIC = 'https://cdn.thegamesdb.net/images/thumb/boxart/front/53-1.jpg';
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((cover) => {
      window.SEARCHES = [];
      window.MOCK_INVOKE = async (body) => {
        if (body.action !== 'search') return { error: null, data: { platforms: [], genres: [], themes: [] } };
        window.SEARCHES.push(body);
        return { error: null, data: { games: [
          { id: 53, name: 'Sonic the Hedgehog', platforms: ['Sega Genesis'], coverImage: null, coverUrl: cover, source: 'tgdb' },
          { id: 54, name: 'Sonic the Hedgehog 2', platforms: ['Sega Genesis'], coverImage: null, coverUrl: null, source: 'tgdb' },
        ] } };
      };
    }, SONIC);
    await openApp(page, 'colecao', { games: [game('sonic', 'Sonic the Hedgehog', 'Mega Drive/Genesis', { igdbId: null })] });
  });

  test('a busca em lote aplica a capa, guarda o id do TheGamesDB e não o usa como id da IGDB', async ({ page }) => {
    await useTool(page, 'covers');
    await page.click('#covers-start');
    await expect(page.locator('#covers-count')).toHaveText('Busca concluída: 1 capa aplicada.', { timeout: 15000 });
    expect((await page.evaluate(() => window.SEARCHES)).every((body) => body.covers === true)).toBe(true);
    expect(await remoteGame(page, 'sonic')).toMatchObject({ igdbId: null, coverImage: null, coverUrl: SONIC, coverSource: 'tgdb', sources: { tgdb: 53 } });
    await expect(page.locator('#collection-grid .game-card[data-id="sonic"] .game-cover-image')).toHaveAttribute('src', SONIC);
  });

  test('no formulário, a opção mostra a fonte e a capa escolhida é gravada', async ({ page }) => {
    await openCard(page, 'sonic');
    await page.click('#cover-search');
    // Só o resultado com capa vira opção.
    await expect(page.locator('.cover-option')).toHaveCount(1);
    await expect(page.locator('.cover-option small')).toContainText('TheGamesDB');
    await page.locator('.cover-option').click();
    await expect(page.locator('#cover-preview img')).toHaveAttribute('src', SONIC);
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'sonic')).toMatchObject({ igdbId: null, coverUrl: SONIC, coverSource: 'tgdb', sources: { tgdb: 53 } });
    await openCard(page, 'sonic');
    await expect(page.locator('#cover-status')).toHaveText('Capa: TheGamesDB.');
  });
});

// "Mais opções": capas da SteamGridDB (ação coverOptions), só pelo clique no formulário.
test.describe('mais opções na SteamGridDB', () => {
  test.use({ allowedErrors: [/^IGDB Edge Function (400|503)/] });
  const thumb = (id) => `https://cdn2.steamgriddb.com/thumb/${id}.jpg`;
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await page.addInitScript((thumbs) => {
      const igdb = window.MOCK_INVOKE;
      window.MOCK_INVOKE = async (body) => {
        if (body.action !== 'coverOptions') return igdb(body);
        window.SEARCHES.push({ action: body.action, q: body.q });
        if (body.q === 'Antiga') return { error: { message: 'x', context: { status: 400, json: async () => ({ error: 'Ação inválida.' }) } }, data: null };
        if (body.q === 'Falha') return { error: { message: 'x', context: { status: 503, json: async () => ({ error: 'As opções extras de capa não estão configuradas (secret STEAMGRIDDB_API_KEY).' }) } }, data: null };
        return { error: null, data: { games: [
          { id: 10, name: 'Hades', coverImage: null, coverUrl: thumbs[0], source: 'sgdb', author: 'Fulano', platforms: [] },
          { id: 10, name: 'Hades', coverImage: null, coverUrl: thumbs[1], source: 'sgdb', author: 'Beltrana', platforms: [] },
        ] } };
      };
    }, [thumb(1), thumb(2)]);
    await openApp(page, 'colecao', { games: [game('hades', 'Hades', 'PC')] });
  });

  test('acrescenta as opções com o crédito do autor e grava a escolhida', async ({ page }) => {
    await openCard(page, 'hades');
    await page.click('#cover-search');
    await expect(page.locator('.cover-option')).toHaveCount(1);
    // A busca comum não chama a SteamGridDB: só o botão.
    expect((await page.evaluate(() => window.SEARCHES)).some((s) => s.action === 'coverOptions')).toBe(false);
    await page.click('#cover-more');
    await expect(page.locator('.cover-option')).toHaveCount(3);
    await expect(page.locator('#cover-more')).toHaveCount(0);
    await expect(page.locator('.cover-option small').nth(1)).toHaveText('SteamGridDB, por Fulano');
    await expect(page.locator('#cover-status')).toContainText('2 da SteamGridDB');
    await page.locator('.cover-option').nth(2).click();
    await expect(page.locator('#cover-preview img')).toHaveAttribute('src', thumb(2));
    await submitForm(page);
    await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
    expect(await remoteGame(page, 'hades')).toMatchObject({ igdbId: null, coverImage: null, coverUrl: thumb(2), coverSource: 'sgdb', sources: { sgdb: 10 } });
  });

  test('com a função igdb antiga (sem a ação), diz para publicá-la de novo', async ({ page }) => {
    await openCard(page, 'hades');
    await page.fill('#game-title', 'Antiga');
    await page.click('#cover-search');
    await page.click('#cover-more');
    await expect(page.locator('#cover-status')).toContainText('versão antiga');
    await expect(page.locator('#cover-status')).toContainText('supabase functions deploy igdb');
  });

  test('sem a chave na função, avisa e mantém o botão para tentar de novo', async ({ page }) => {
    await openCard(page, 'hades');
    await page.fill('#game-title', 'Falha');
    await page.click('#cover-search');
    await expect(page.locator('#cover-more')).toBeVisible();
    await page.click('#cover-more');
    await expect(page.locator('#cover-status')).toContainText('STEAMGRIDDB_API_KEY');
    await expect(page.locator('#cover-more')).toBeEnabled();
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
    await expect(page.locator('#covers-track')).toHaveAttribute('aria-valuenow', '100');
    // As duas cópias de Elden Ring usam a mesma pesquisa; o jogo que já tinha capa não é pesquisado.
    // Pokémon Red não tem resultado para Game Boy e é pesquisado de novo sem a plataforma.
    const searches = await page.evaluate(() => window.SEARCHES);
    expect(searches.map((s) => `${s.q}|${s.platform}`)).toEqual(['Elden Ring|167', 'Hades|6', 'Pokémon Red|33', 'Pokémon Red|']);
    for (let i = 1; i < searches.length; i++) expect(searches[i].t - searches[i - 1].t).toBeGreaterThanOrEqual(3100);
    const covers = Object.fromEntries((await remoteGames(page)).map((g) => [g.id, g.coverImage]));
    expect(covers).toEqual({ elden: 'capaA', 'elden-2': 'capaA', hades: null, red: null, zelda: 'jatem' });
    await expect(page.locator('#covers-pending strong')).toHaveText(['Hades', 'Pokémon Red']);
    await expect(page.locator('#covers-copy')).toContainText('A busca já passou por todos os jogos sem capa');
    await expect(page.locator('#covers-start')).toBeHidden();

    // Escolher na própria lista: as opções vêm só pelo nome, de todas as plataformas. Hades foi pesquisado pela
    // plataforma no lote, então abrir pesquisa pelo nome; Pokémon Red já foi pesquisado sem a plataforma.
    const before = await page.evaluate(() => window.SEARCHES.length);
    await page.click('[data-cover-pending="hades"]');
    await expect(page.locator('#covers-pending .pending-options .cover-option')).toHaveCount(1);
    expect(await page.evaluate(() => window.SEARCHES.at(-1))).toMatchObject({ q: 'Hades', platform: '', limit: 30 });
    await page.click('[data-cover-pending="red"]');
    await expect(page.locator('#covers-pending .pending-note')).toHaveText('Nenhuma capa encontrada com este título.');
    await page.click('[data-cover-pending="hades"]');
    await page.click('[data-cover-pick="hades"]');
    await expect(page.locator('#toast')).toHaveText('Capa de “Hades” aplicada.');
    expect(await remoteGame(page, 'hades')).toMatchObject({ coverImage: 'capaH', igdbId: 21 });
    await expect(page.locator('#covers-pending strong')).toHaveText(['Pokémon Red']);
    expect(await page.evaluate(() => window.SEARCHES.length)).toBe(before + 1);

    // "Buscar por outro nome" abre o formulário já buscando.
    await page.click('[data-cover-pending="red"]');
    await page.click('[data-cover-form="red"]');
    await expect(page.locator('#covers-dialog')).not.toHaveAttribute('open');
    await expect(page.locator('#game-title')).toHaveValue('Pokémon Red');
    await expect(page.locator('#cover-query')).toBeVisible();
  });

  test('usa o id dos jogos já vinculados e tenta sem a plataforma quando nada aparece', async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page, 'colecao', { games: [
      game('ligado', 'Nome Qualquer', 'PlayStation 5', { igdbId: 77 }),
      game('ligado-sem', 'Elden Ring', 'PlayStation 5', { igdbId: 88 }),
      game('okami', 'Okami', 'Nintendo Switch'),
    ] });
    await useTool(page, 'covers');
    await page.click('#covers-start');
    await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 30000 });
    await expect(page.locator('#covers-count')).toHaveText('Busca concluída: 3 capas aplicadas.');
    const saved = Object.fromEntries((await remoteGames(page)).map((g) => [g.id, [g.coverImage, g.igdbId]]));
    // Pelo id: sem pesquisa por título. Vinculado sem capa na IGDB: pesquisa pelo título, mas mantém o vínculo.
    expect(saved).toEqual({ ligado: ['capaVinculada', 77], 'ligado-sem': ['capaA', 88], okami: ['capaO', 31] });
    const searches = await page.evaluate(() => window.SEARCHES.map((s) => s.ids ? `ids:${s.ids.join(',')}` : `${s.q}|${s.platform}`));
    expect(searches).toEqual(['ids:77,88', 'Elden Ring|167', 'Okami|130', 'Okami|']);
  });

  test('a lista para escolher continua depois de recarregar e pode ser pesquisada de novo', async ({ page }) => {
    await page.addInitScript(mockIgdb, 'ok');
    await openApp(page, 'colecao', { games: [game('hades', 'Hades', 'PC'), game('rpg', 'Sem Resultado', 'PC')] });
    await useTool(page, 'covers');
    await page.click('#covers-start');
    await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 30000 });
    await expect(page.locator('#covers-pending strong')).toHaveText(['Hades', 'Sem Resultado']);

    await page.reload();
    await expect(page.locator('#save-status')).toHaveText(/sincronizada/);
    await useTool(page, 'covers');
    await expect(page.locator('#covers-pending strong')).toHaveText(['Hades', 'Sem Resultado']);
    await expect(page.locator('#covers-start')).toBeHidden();

    // Depois de recarregar, abrir um jogo da lista pesquisa (os resultados da busca não ficam guardados).
    const before = await page.evaluate(() => window.SEARCHES.length);
    await page.click('[data-cover-pending="hades"]');
    await expect(page.locator('#covers-pending .pending-options .cover-option')).toHaveCount(1);
    expect(await page.evaluate(() => window.SEARCHES.length)).toBe(before + 1);

    // Pesquisar de novo: a lista sai e a busca volta a oferecer os dois jogos.
    await page.click('#covers-retry');
    await expect(page.locator('#covers-pending')).toBeHidden();
    await expect(page.locator('#covers-copy')).toContainText('2 jogos estão sem capa');
    await expect(page.locator('#covers-start')).toBeVisible();
  });

  test.describe('com uma função igdb antiga', () => {
    test.use({ allowedErrors: [/^IGDB Edge Function 400/] });
    test('sem a busca por id, os jogos vinculados vão pela pesquisa por título', async ({ page }) => {
      await page.addInitScript(mockIgdb, 'sem-ids');
      await openApp(page, 'colecao', { games: [game('ligado-sem', 'Elden Ring', 'PlayStation 5', { igdbId: 88 })] });
      await useTool(page, 'covers');
      await page.click('#covers-start');
      await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 30000 });
      await expect(page.locator('#covers-count')).toHaveText('Busca concluída: 1 capa aplicada.');
      expect((await remoteGame(page, 'ligado-sem')).coverImage).toBe('capaA');
    });
  });

  test.describe('com o limite de pesquisas', () => {
    test.use({ allowedErrors: [/^IGDB Edge Function (429|502)/] });

    test('no limite diário, para na hora e diz quando pode continuar', async ({ page }) => {
      await page.addInitScript(mockIgdb, 'dia');
      await openApp(page);
      await useTool(page, 'covers');
      await page.click('#covers-start');
      await expect(page.locator('#covers-stop')).toBeHidden({ timeout: 3000 });
      await expect(page.locator('#covers-count')).toHaveText(/^Limite de 2.000 pesquisas por dia atingido\. A busca pode continuar a partir de \d{2}\/\d{2}/);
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
