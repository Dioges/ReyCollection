// Trocar a plataforma de vários jogos de uma vez (modo de seleção da coleção).
import { expect, game, openApp, openCard, remoteGame, test, titles } from './helpers.mjs';

const GAMES = [
  game('a', 'Bloodborne', 'PS4 Pro'),
  game('b', 'Persona 5', 'PS4 Pro'),
  game('c', 'Halo', 'Xbox'),
  game('d', 'Uncharted 4', 'PlayStation 4'),
];
const card = (page, id) => page.locator(`#collection-grid .game-card[data-id="${id}"]`);

test('seleciona jogos e troca a plataforma de todos, com Desfazer', async ({ page }) => {
  await openApp(page, 'colecao', { games: GAMES });
  await expect(page.locator('#selection-bar')).toBeHidden();
  await page.click('#select-toggle');
  await expect(page.locator('#selection-bar')).toBeVisible();
  await expect(page.locator('#bulk-apply')).toBeDisabled();

  // No modo de seleção, o clique marca o jogo em vez de abrir a edição.
  await openCard(page, 'a');
  await openCard(page, 'b');
  await expect(page.locator('#game-dialog')).not.toBeVisible();
  await expect(card(page, 'a')).toHaveClass(/selected/);
  await expect(page.locator('#selection-count')).toHaveText('2 jogos selecionados');
  await openCard(page, 'b');
  await expect(page.locator('#selection-count')).toHaveText('1 jogo selecionado');
  await openCard(page, 'b');

  // Sem plataforma escolhida, nada muda.
  await page.click('#bulk-apply');
  await expect(page.locator('#toast')).toHaveText('Escolha a nova plataforma.');
  // A plataforma fora da lista do formulário aparece no grupo "Da sua coleção".
  await expect(page.locator('#bulk-platform optgroup[label="Da sua coleção"] option')).toHaveText(['PS4 Pro']);

  await page.selectOption('#bulk-platform', 'PlayStation 4');
  await page.click('#bulk-apply');
  await expect(page.locator('#toast')).toContainText('2 jogos passaram para “PlayStation 4”.');
  await expect(page.locator('#selection-bar')).toBeHidden();
  expect((await remoteGame(page, 'a')).platform).toBe('PlayStation 4');
  expect((await remoteGame(page, 'b')).platform).toBe('PlayStation 4');
  expect((await remoteGame(page, 'c')).platform).toBe('Xbox');
  await expect(page.locator('#filter-chips [data-chip="PS4 Pro"]')).toHaveCount(0);

  await page.click('#toast .toast-action');
  await expect(page.locator('#toast')).toHaveText('Plataformas restauradas.');
  expect((await remoteGame(page, 'a')).platform).toBe('PS4 Pro');
  expect((await remoteGame(page, 'b')).platform).toBe('PS4 Pro');
  expect((await remoteGame(page, 'd')).platform).toBe('PlayStation 4');
});

test('Selecionar todos usa os filtros; sair da tela ou Cancelar limpa a seleção', async ({ page }) => {
  await openApp(page, 'colecao', { games: GAMES });
  await page.selectOption('#collection-platform-filter', 'PS4 Pro');
  await page.click('#select-toggle');
  await page.click('#select-all');
  await expect(page.locator('#selection-count')).toHaveText('2 jogos selecionados');
  await expect(page.locator('#select-all')).toHaveText('Limpar seleção');
  await page.click('#select-all');
  await expect(page.locator('#selection-count')).toHaveText('Escolha os jogos');
  await page.click('#select-all');

  await page.click('#select-cancel');
  await expect(page.locator('#selection-bar')).toBeHidden();
  await openCard(page, 'a');
  await expect(page.locator('#dialog-title')).toHaveText('Editar jogo.');
  await page.click('#cancel-dialog');

  await page.click('#select-toggle');
  await openCard(page, 'a');
  await page.click('[data-view="inicio"]');
  await page.click('[data-view="colecao"]');
  await expect(page.locator('#selection-bar')).toBeHidden();
  expect(await titles(page)).toHaveLength(2);
  await expect(page.locator('#collection-grid .game-card.selected')).toHaveCount(0);
});

test('Esc cancela a seleção, mas não enquanto um diálogo está aberto', async ({ page }) => {
  await openApp(page, 'colecao', { games: GAMES });
  await page.click('#select-toggle');
  await openCard(page, 'a');
  await expect(page.locator('#selection-count')).toHaveText('1 jogo selecionado');
  // Com o perfil aberto, o Esc fecha só o diálogo.
  await page.click('#account-button');
  await page.keyboard.press('Escape');
  await expect(page.locator('#account-dialog')).not.toHaveAttribute('open');
  await expect(page.locator('#selection-bar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#selection-bar')).toBeHidden();
  await expect(page.locator('#select-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#collection-grid .game-card.selected')).toHaveCount(0);
});
