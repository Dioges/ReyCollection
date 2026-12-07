// Lista de desejos: "Comprei!" e as opções do menu de cada jogo.
import { cardAction, expect, openApp, remoteGame, submitForm, test } from './helpers.mjs';

const menu = (page, grid, id) => page.locator(`${grid} .game-card[data-id="${id}"] .card-menu-items button`).allTextContents();
const wishlistOption = (page) => page.locator('#game-wishlist + .checkmark');

test('jogo possuído não oferece voltar para a lista de desejos', async ({ page }) => {
  await openApp(page);
  expect((await menu(page, '#collection-grid', 'bb')).join('|')).not.toMatch(/desejo/i);
  await cardAction(page, 'edit', 'bb');
  await expect(wishlistOption(page)).toBeHidden();
  await page.click('#cancel-dialog');
  // Num jogo novo, a opção continua.
  await page.click('#add-game-top');
  await page.click('#manual-entry-button');
  await expect(wishlistOption(page)).toBeVisible();
});

test('Comprei! registra a compra e move o jogo para a coleção', async ({ page }) => {
  await openApp(page, 'wishlist');
  const card = page.locator('#wishlist-grid .game-card[data-id="eeeee"]');
  expect((await menu(page, '#wishlist-grid', 'eeeee')).join('|')).toMatch(/Comprei!/);
  // Cancelar não muda nada.
  await card.locator('.bought-button').click();
  await expect(page.locator('#dialog-title')).toHaveText('Registrar compra.');
  await expect(page.locator('#submit-label')).toHaveText('Mover para a coleção');
  await expect(page.locator('#game-price')).toBeFocused();
  await expect(wishlistOption(page)).toBeHidden();
  await page.click('#cancel-dialog');
  expect((await remoteGame(page, 'eeeee')).wishlist).toBe(true);
  // Salvar com o preço.
  const before = (await remoteGame(page, 'eeeee')).addedAt;
  await card.locator('.bought-button').click();
  await page.fill('#game-price', '149.90');
  await submitForm(page);
  await expect(page.locator('#toast')).toHaveText('“Hollow Knight: Silksong” agora está na sua coleção.');
  const saved = await remoteGame(page, 'eeeee');
  expect(saved).toMatchObject({ wishlist: false, price: 149.9 });
  expect(saved.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(saved.addedAt).toBeGreaterThan(before);
  await expect(card).toHaveCount(0);
  // Entra como o mais recente da visão geral.
  await page.click('[data-view="inicio"]');
  await expect(page.locator('#recent-grid .game-title').first()).toHaveText('Hollow Knight: Silksong');
});
