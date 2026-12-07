// Lista de desejos: "Comprei!" e as opções do menu de cada jogo.
import { openCard, expect, openApp, remoteGame, submitForm, test } from './helpers.mjs';

const wishlistOption = (page) => page.locator('#game-wishlist + .checkmark');

test('jogo possuído não oferece voltar para a lista de desejos', async ({ page }) => {
  await openApp(page);
  await openCard(page, 'bb');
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
  // Clicar no cartão edita o desejo; o botão Comprei! não abre a edição.
  await openCard(page, 'eeeee', '#wishlist-grid');
  await expect(page.locator('#dialog-title')).toHaveText('Editar jogo.');
  await expect(page.locator('#delete-game')).toHaveText('Excluir da lista');
  await expect(wishlistOption(page)).toBeVisible();
  await page.click('#cancel-dialog');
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
