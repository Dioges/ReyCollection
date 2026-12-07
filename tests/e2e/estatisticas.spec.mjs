// Painel "Seus números" da visão geral e o campo "Finalizado em" do formulário.
import { expect, game, openApp, openCard, remoteGame, submitForm, test } from './helpers.mjs';

const GAMES = [
  game('a', 'Bloodborne', 'PlayStation 4', { price: 100, date: '2025-02-01', status: 'Finalizado', rating: 9 }),
  game('b', 'Hades', 'Nintendo Switch', { price: 50, date: '2026-03-01', digital: true, rating: 8 }),
  game('c', 'Halo', 'Xbox', { price: 30, date: '2026-04-01' }),
  game('d', 'Celeste', 'PC', { status: 'Pausado' }),
  game('e', 'Desejo', 'PC', { price: 500, wishlist: true }),
];

test('mostra gastos, finalizados, notas, mídia e fila', async ({ page }) => {
  await openApp(page, 'inicio', { games: GAMES });
  const rows = (id) => page.locator(`#${id} .bar-row .platform-info`);
  await expect(rows('spending-year')).toHaveText([/^2026R\$\s?80,00 · 2 jogos$/, /^2025R\$\s?100,00 · 1 jogo$/]);
  await expect(rows('spending-platform').first()).toHaveText(/^PlayStation 4R\$\s?100,00 · 1 jogo$/);
  await expect(rows('finished-year')).toHaveText(['Sem data1 jogo']);
  await expect(page.locator('#finished-year .stats-hint')).toBeVisible();
  await expect(page.locator('#stats-rating')).toHaveText('8,5');
  await expect(page.locator('#stats-media')).toHaveText('3 físicos · 1 digital');
  await expect(page.locator('#stats-queue')).toHaveText('2');
  await expect(page.locator('#stats-pace')).toHaveText(/Finalize jogos .* Há também 1 jogo pausado\.$/);
});

test('"Finalizado em" aparece com o status Finalizado e entra nas estatísticas', async ({ page }) => {
  await openApp(page, 'colecao', { games: GAMES });
  await openCard(page, 'c');
  await expect(page.locator('#finished-field')).toBeHidden();
  await page.selectOption('#game-status', 'Finalizado');
  await expect(page.locator('#finished-field')).toBeVisible();
  // Preenchido com a data de hoje; a pessoa pode trocar.
  await expect(page.locator('#game-finished')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await page.fill('#game-finished', '2026-01-15');
  await submitForm(page);
  expect((await remoteGame(page, 'c')).finishedAt).toBe('2026-01-15');

  // Jogo já finalizado, sem data: o campo aparece vazio.
  await openCard(page, 'a');
  await expect(page.locator('#finished-field')).toBeVisible();
  await expect(page.locator('#game-finished')).toHaveValue('');
  await page.click('#cancel-dialog');

  // Sair do status Finalizado apaga a data.
  await openCard(page, 'c');
  await expect(page.locator('#game-finished')).toHaveValue('2026-01-15');
  await page.selectOption('#game-status', 'Jogando');
  await submitForm(page);
  expect((await remoteGame(page, 'c')).finishedAt).toBe('');

  await page.click('[data-view="inicio"]');
  await expect(page.locator('#finished-year .bar-row .platform-info')).toHaveText(['Sem data1 jogo']);
});
