// Cadastro, edição e exclusão de jogos.
import { backToTab, openCard, expect, openApp, openManualForm, remoteGame, remoteGames, submitForm, test, titles } from './helpers.mjs';

test.beforeEach(({ page }) => openApp(page));

test('cadastro manual grava no banco e aparece na coleção', async ({ page }) => {
  await openManualForm(page);
  await page.fill('#game-title', 'Astro Bot');
  await page.selectOption('#game-platform', 'PlayStation 5');
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  await expect(page.locator('#toast')).toHaveText('Jogo adicionado à coleção.');
  expect(await titles(page)).toContain('Astro Bot');
  const saved = (await remoteGames(page)).find((g) => g.title === 'Astro Bot');
  expect(saved).toMatchObject({ platform: 'PlayStation 5', wishlist: false, digital: false });
});

test('jogo repetido avisa antes e só grava no segundo clique', async ({ page }) => {
  const count = (await remoteGames(page)).length;
  await openManualForm(page);
  await page.fill('#game-title', 'pokemon red');
  await page.selectOption('#game-platform', 'Game Boy');
  await submitForm(page);
  await expect(page.locator('#duplicate-warning')).toBeVisible();
  await expect(page.locator('#duplicate-warning')).toContainText('Pokémon Red');
  expect(await remoteGames(page)).toHaveLength(count);
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  expect(await remoteGames(page)).toHaveLength(count + 1);
  // Um cadastro novo começa sem o aviso.
  await page.click('#add-game-top');
  await expect(page.locator('#duplicate-warning')).toBeHidden();
});

test('cópia digital não é repetida da física, mas duas digitais são', async ({ page }) => {
  const addDigital = async () => {
    await openManualForm(page);
    await page.fill('#game-title', 'Pokémon Red');
    await page.selectOption('#game-platform', 'Game Boy');
    await page.check('#game-digital', { force: true });
    await submitForm(page);
  };
  await addDigital();
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  const digital = (await remoteGames(page)).find((g) => g.title === 'Pokémon Red' && g.digital);
  expect(digital).toBeTruthy();
  await expect(page.locator(`#collection-grid .game-card[data-id="${digital.id}"] .game-meta`)).toContainText('Digital');
  await addDigital();
  await expect(page.locator('#duplicate-warning')).toBeVisible();
  await page.click('#cancel-dialog');
  // Editar abre com a caixa marcada.
  await openCard(page, digital.id);
  await expect(page.locator('#game-digital')).toBeChecked();
});

test('editar sem trocar título e plataforma salva direto', async ({ page }) => {
  await openCard(page, 'ffffff');
  await page.fill('#game-notes', 'editado');
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  expect((await remoteGame(page, 'ffffff')).notes).toBe('editado');
});

test('clicar no cartão abre a edição', async ({ page }) => {
  await openCard(page, 'bb');
  await expect(page.locator('#dialog-title')).toHaveText('Editar jogo.');
  await expect(page.locator('#game-title')).toHaveValue('Elden Ring');
  await expect(page.locator('#delete-game')).toHaveText('Excluir jogo');
  await page.click('#cancel-dialog');
  // Pelo teclado: Tab chega ao cartão e Enter abre.
  await page.focus('#collection-grid .game-card[data-id="ccc"] .card-open');
  await page.keyboard.press('Enter');
  await expect(page.locator('#game-title')).toHaveValue('Super Metroid');
  await page.click('#cancel-dialog');
  // Um jogo novo não tem o botão Excluir.
  await openManualForm(page);
  await expect(page.locator('#delete-game')).toBeHidden();
});

test('excluir pela edição e desfazer devolve o jogo à mesma posição', async ({ page }) => {
  const before = (await remoteGames(page)).map((g) => g.id);
  await openCard(page, 'bb');
  await page.click('#delete-game');
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  await expect(page.locator('#toast')).toContainText('“Elden Ring” excluído.');
  expect(await titles(page)).not.toContain('Elden Ring');
  expect((await remoteGames(page)).map((g) => g.id)).not.toContain('bb');
  await page.click('.toast-action');
  await expect(page.locator('#toast')).toHaveText('Jogo restaurado.');
  expect((await remoteGames(page)).map((g) => g.id)).toEqual(before);
  expect(await titles(page)).toContain('Elden Ring');
});

test('jogo escolhido na pesquisa da IGDB entra com a capa', async ({ page }) => {
  await page.evaluate(() => {
    window.MOCK_INVOKE = async (body) => ({ error: null, data: body.action === 'search'
      ? { games: [{ id: 77, name: 'Astral Chain', platforms: ['Nintendo Switch'], coverImage: 'co1abc', genres: ['Action'] }] }
      : { platforms: [], genres: [], themes: [] } });
  });
  await page.click('#add-game-top');
  await page.fill('#igdb-search-input', 'astral');
  await page.click('#igdb-search-submit');
  await page.click('[data-igdb-select="0"]');
  await expect(page.locator('#cover-preview img')).toHaveAttribute('src', /co1abc\.jpg$/);
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  const saved = (await remoteGames(page)).find((g) => g.title === 'Astral Chain');
  expect(saved).toMatchObject({ platform: 'Nintendo Switch', igdbId: 77, coverImage: 'co1abc' });
});

test('jogo do TheGamesDB (IGDB fora do ar) entra com a capa dele e sem vínculo com a IGDB', async ({ page }) => {
  const COVER = 'https://cdn.thegamesdb.net/images/thumb/boxart/front/53-1.jpg';
  await page.evaluate((cover) => {
    window.MOCK_INVOKE = async (body) => ({ error: null, data: body.action === 'search'
      ? { games: [{ id: 53, name: 'Sonic the Hedgehog', platforms: ['Sega Genesis'], coverImage: null, coverUrl: cover, genres: [], summary: 'Corre', source: 'tgdb' }] }
      : { platforms: [], genres: [], themes: [] } });
  }, COVER);
  await page.click('#add-game-top');
  await page.fill('#igdb-search-input', 'sonic');
  await page.click('#igdb-search-submit');
  await expect(page.locator('#igdb-results img')).toHaveAttribute('src', COVER);
  await page.click('[data-igdb-select="0"]');
  await expect(page.locator('#cover-preview img')).toHaveAttribute('src', COVER);
  await expect(page.locator('#cover-status')).toHaveText('Capa: TheGamesDB.');
  await expect(page.locator('#game-notes')).toHaveValue('Resumo TheGamesDB: Corre');
  await page.selectOption('#game-platform', 'Mega Drive/Genesis');
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  const saved = (await remoteGames(page)).find((g) => g.title === 'Sonic the Hedgehog');
  expect(saved).toMatchObject({ igdbId: null, coverImage: null, coverUrl: COVER, coverSource: 'tgdb', sources: { tgdb: 53 } });
  await expect(page.locator(`#collection-grid .game-card[data-id="${saved.id}"] .game-cover-image`)).toHaveAttribute('src', COVER);
});

test('alterações de outro dispositivo aparecem ao voltar para a aba', async ({ page }) => {
  // O app espera 5 s entre duas buscas no banco; a primeira foi ao abrir.
  await page.waitForTimeout(5200);
  await page.evaluate(() => window.MOCK_REMOTE_EDIT((games) => [
    { ...games[0], id: 'novo', title: 'Jogo do celular', updatedAt: Date.now() },
    ...games.map((g) => (g.id === 'bb' ? { ...g, title: 'Elden Ring (editado no celular)', updatedAt: Date.now() } : g)),
  ]));
  await backToTab(page);
  await expect(page.locator('#toast')).toHaveText('A coleção foi atualizada com alterações de outro dispositivo.');
  expect(await titles(page)).toEqual(expect.arrayContaining(['Jogo do celular', 'Elden Ring (editado no celular)']));
});

test('o rodapé mostra quando a coleção foi salva', async ({ page }) => {
  await openCard(page, 'ffffff');
  await page.fill('#game-notes', 'salvo');
  await submitForm(page);
  await expect(page.locator('#save-status')).toHaveText('● Coleção salva no banco');
});

test('falha ao salvar: avisa no rodapé, mantém o diálogo aberto e desfaz a alteração', async ({ page }) => {
  await page.evaluate(() => { window.MOCK_SAVE_ERROR = 'erro simulado'; });
  await openCard(page, 'ffffff');
  await page.fill('#game-notes', 'não vai salvar');
  await submitForm(page);
  await expect(page.locator('#save-status')).toHaveText('Falha ao salvar: erro simulado');
  // O diálogo continua aberto com o que foi digitado, para tentar de novo.
  await expect(page.locator('#game-dialog')).toHaveAttribute('open');
  await expect(page.locator('#game-notes')).toHaveValue('não vai salvar');
  expect((await remoteGame(page, 'ffffff')).notes).toBe('');
  // Com o banco de volta, o mesmo envio grava.
  await page.evaluate(() => { window.MOCK_SAVE_ERROR = null; });
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  expect((await remoteGame(page, 'ffffff')).notes).toBe('não vai salvar');
});

test('abrir a edição leva o foco ao título, mas não o tira de quem já foi para outro campo', async ({ page }) => {
  await openCard(page, 'ffffff');
  await expect(page.locator('#game-title')).toBeFocused();
  await page.click('#cancel-dialog');
  // Antes, o foco ia para o título 50 ms depois de abrir, mesmo que outro campo já estivesse em uso:
  // o texto digitado nesse intervalo acabava no título.
  const active = await page.evaluate(async () => {
    document.querySelector('#collection-grid .game-card[data-id="ffffff"] .card-open').click();
    document.querySelector('#game-notes').focus();
    await new Promise((resolve) => setTimeout(resolve, 150));
    return document.activeElement.id;
  });
  expect(active).toBe('game-notes');
});
