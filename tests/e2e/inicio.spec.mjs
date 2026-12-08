// Tela de início: resumo da coleção, jogos recentes, plataformas e prévia da lista de desejos.
import { expect, game, openApp, test, titles } from './helpers.mjs';

// Coleção pequena, com números fáceis de conferir: 3 jogos possuídos e 1 desejo (que não entra nas contas).
const GAMES = [
  game('a', 'Alpha', 'PC', { status: 'Finalizado', price: 100, addedAt: 1 }),
  game('b', 'Beta', 'PC', { status: 'Jogando', price: 50, addedAt: 2 }),
  game('c', 'Gamma', 'PlayStation 5', { addedAt: 3 }),
  game('w', 'Desejado', 'PC', { wishlist: true, price: 300, addedAt: 4 }),
];

test('resumo conta só os jogos possuídos', async ({ page }) => {
  await openApp(page, 'inicio', { games: GAMES });
  await expect(page.locator('#stat-total')).toHaveText('3');
  await expect(page.locator('#stat-finished')).toHaveText('1');
  await expect(page.locator('#stat-playing')).toHaveText('1');
  await expect(page.locator('#stat-value')).toHaveText(/150,00/);
  // Barra de finalizados: 1 de 3.
  await expect(page.locator('#finished-progress')).toHaveAttribute('style', /width: 33\.3/);
});

test('recentes, plataformas e prévia de desejos', async ({ page }) => {
  await openApp(page, 'inicio', { games: GAMES });
  expect(await titles(page, '#recent-grid')).toEqual(['Gamma', 'Beta', 'Alpha']);
  const platforms = page.locator('#platform-summary .platform-row');
  await expect(platforms).toHaveCount(2);
  await expect(platforms.nth(0)).toContainText('PC');
  await expect(platforms.nth(0)).toContainText('2 jogos');
  await expect(platforms.nth(0)).toContainText('67%');
  await expect(platforms.nth(1)).toContainText('PlayStation 5');
  await expect(platforms.nth(1)).toContainText('1 jogo');
  await expect(page.locator('#wishlist-preview .wishlist-preview-item')).toHaveText([/Desejado/]);
});

// Cada teste abre o app uma vez só: abrir de novo o mesmo endereço muda só o #, sem recarregar a página.
test('coleção vazia mostra os convites para começar', async ({ page }) => {
  await openApp(page, 'inicio', { games: [] });
  await expect(page.locator('#recent-grid .empty-state')).toContainText('Sua coleção começa aqui');
  await expect(page.locator('#platform-summary')).toContainText('ainda não tem jogos');
  await expect(page.locator('#wishlist-preview')).toContainText('Ainda não há jogos na sua lista');
});
