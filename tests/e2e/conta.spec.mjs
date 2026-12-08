// Conta e sessão: primeira visita anônima, vincular conta, entrar em conta existente e migração do formato antigo.
// São os fluxos de maior risco na migração para o app novo: perder a sessão anônima é perder a coleção.
import { expect, game, openApp, remoteGames, test, titles } from './helpers.mjs';

// Prepara o Supabase simulado antes de a página abrir (ver os ganchos em fixtures/mock-supabase.js).
const mockBefore = (page, hooks) => page.addInitScript((values) => Object.assign(window, values), hooks);
const authCalls = (page) => page.evaluate(() => window.MOCK_AUTH_CALLS);
const redirectTo = (page) => `${new URL(page.url()).origin}/`;

test('primeira visita cria uma sessão anônima guardada em rey-collection-auth', async ({ page }) => {
  await mockBefore(page, { MOCK_USER: 'none', MOCK_NO_ROW: true });
  await openApp(page);
  expect(await authCalls(page)).toEqual([{ method: 'signInAnonymously' }]);
  // A chave da sessão no navegador não pode mudar: é ela que mantém o acesso de quem não tem login.
  expect(await page.evaluate(() => window.MOCK_CLIENT_OPTIONS.auth.storageKey)).toBe('rey-collection-auth');
  await expect(page.locator('#account-name')).toHaveText('Salvar coleção');
  await expect(page.locator('#collection-grid .game-card')).toHaveCount(0);
});

test('com uma sessão guardada, não cria outra', async ({ page }) => {
  await openApp(page);
  expect(await authCalls(page)).toEqual([]);
  await expect(page.locator('#account-name')).toHaveText('Pessoa Teste');
});

test('vincular o Google mantém a coleção anônima e volta para o próprio app', async ({ page }) => {
  await mockBefore(page, { MOCK_USER: 'anonymous' });
  await openApp(page);
  await page.click('#account-button');
  await expect(page.locator('#signed-in-group')).toBeHidden();
  await page.click('#link-group [data-provider="google"]');
  await expect.poll(() => authCalls(page)).toEqual([{ method: 'linkIdentity', provider: 'google', redirectTo: redirectTo(page) }]);
  // Vincular não guarda jogos para combinar depois nem marca a coleção como transferida.
  expect(await page.evaluate(() => sessionStorage.getItem('rey-auth-pending-games'))).toBeNull();
  expect(await page.evaluate(() => window.MOCK_TRANSFERRED)).toBeUndefined();
});

test('entrar em conta existente guarda os jogos e marca a coleção anônima como transferida', async ({ page }) => {
  await mockBefore(page, { MOCK_USER: 'anonymous' });
  await openApp(page);
  await page.click('#account-button');
  await page.click('#signin-group [data-provider="apple"]');
  await expect.poll(() => authCalls(page)).toEqual([{ method: 'signInWithOAuth', provider: 'apple', redirectTo: redirectTo(page) }]);
  const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('rey-auth-pending-games')));
  expect(pending.map((g) => g.id)).toEqual((await remoteGames(page)).map((g) => g.id));
  expect(await page.evaluate(() => window.MOCK_TRANSFERRED)).toEqual(expect.any(String));
});

test('na volta do login, os jogos guardados são combinados com os da conta', async ({ page }) => {
  const local = [
    game('local', 'Celeste', 'PC'),
    game('both', 'Hades', 'PC', { notes: 'editado antes do login', updatedAt: 10 }),
  ];
  const account = [game('both', 'Hades', 'PC', { notes: 'versão da conta', updatedAt: 1 }), game('acc', 'Elden Ring', 'PlayStation 5')];
  await page.addInitScript((list) => sessionStorage.setItem('rey-auth-pending-games', JSON.stringify(list)), local);
  await openApp(page, 'colecao', { games: account });
  expect((await titles(page)).sort()).toEqual(['Celeste', 'Elden Ring', 'Hades']);
  // Fica a versão mais nova de cada jogo, e o resultado é gravado no banco.
  const remote = await remoteGames(page);
  expect(remote.map((g) => g.id).sort()).toEqual(['acc', 'both', 'local']);
  expect(remote.find((g) => g.id === 'both').notes).toBe('editado antes do login');
  expect(await page.evaluate(() => sessionStorage.getItem('rey-auth-pending-games'))).toBeNull();
});

test('jogos do formato antigo do navegador sobem para o banco e a chave antiga é apagada', async ({ page }) => {
  await mockBefore(page, { MOCK_NO_ROW: true });
  await page.addInitScript((list) => localStorage.setItem('rey-collection-v1', JSON.stringify(list)), [game('old', 'Chrono Trigger', 'PC')]);
  await openApp(page);
  expect(await titles(page)).toEqual(['Chrono Trigger']);
  expect((await remoteGames(page)).map((g) => g.title)).toEqual(['Chrono Trigger']);
  expect(await page.evaluate(() => localStorage.getItem('rey-collection-v1'))).toBeNull();
});
