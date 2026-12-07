// Sem internet: o app abre com a última cópia da coleção salva no navegador, só para leitura.
import { readFileSync } from 'node:fs';
import { expect, openApp, openCard, remoteGames, submitForm, test, titles } from './helpers.mjs';

async function goOffline(page) {
  await page.addInitScript(() => { window.MOCK_OFFLINE = true; });
  await page.reload();
  await expect(page.locator('#save-status')).toHaveText(/^Sem conexão: cópia de .+, só para leitura$/);
}

test('abre com a cópia salva e não deixa gravar', async ({ page }) => {
  await openApp(page);
  const before = await titles(page);
  await goOffline(page);
  await expect(page.locator('#toast')).toContainText('Sem conexão');
  expect(await titles(page)).toEqual(before);
  await page.evaluate(() => { window.MOCK_WRITES = 0; });

  // Adicionar avisa sem abrir o formulário.
  await page.click('#add-game-top');
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  await expect(page.locator('#toast')).toHaveText('Sem conexão: a coleção está só para leitura até a internet voltar.');

  // Abrir um jogo mostra os detalhes, mas salvar é bloqueado e nada muda.
  await openCard(page, 'bb');
  await page.fill('#game-title', 'Outro nome');
  await submitForm(page);
  await expect(page.locator('#game-dialog')).toHaveAttribute('open');
  await page.click('#cancel-dialog');
  expect(await titles(page)).toContain('Elden Ring');
  expect(await page.evaluate(() => window.MOCK_WRITES)).toBe(0);
});

test('a cópia acompanha as gravações e some ao sair da conta', async ({ page }) => {
  await openApp(page);
  await openCard(page, 'bb');
  await page.fill('#game-title', 'Elden Ring editado');
  await submitForm(page);
  await expect(page.locator('#game-dialog')).not.toHaveAttribute('open');
  const copy = await page.evaluate(() => JSON.parse(localStorage.getItem('rey-collection-offline')));
  expect(copy.userId).toBe('u1');
  expect(copy.games).toEqual(await remoteGames(page));
  // Sair da conta (o confirm é aceito aqui) apaga a cópia.
  page.removeAllListeners('dialog');
  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#account-button');
  // Depois de sair a página recarrega; sem banco, ela só abriria com a cópia se a cópia ainda existisse.
  await page.addInitScript(() => { window.MOCK_OFFLINE = true; });
  await page.click('#sign-out-button');
  await expect(page.locator('#save-status')).toHaveText(/^Banco não configurado ou indisponível/);
  expect(await page.evaluate(() => localStorage.getItem('rey-collection-offline'))).toBeNull();
});

test('sem cópia salva, mostra que o banco está indisponível', async ({ page }) => {
  await page.addInitScript(() => { window.MOCK_OFFLINE = true; });
  await page.goto('/#colecao');
  await expect(page.locator('#save-status')).toHaveText(/^Banco não configurado ou indisponível/);
  expect(await titles(page)).toEqual([]);
});

test('manifesto e ícones do app instalável', async ({ page, request }) => {
  await openApp(page, 'inicio');
  const href = await page.getAttribute('link[rel="manifest"]', 'href');
  const response = await request.get(`/${href}`);
  expect(response.headers()['content-type']).toContain('application/manifest+json');
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: 'Rey Collection', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) expect((await request.get(`/${icon.src}`)).headers()['content-type']).toBe('image/png');
  // O servidor local não entrega arquivos fora da lista (como o próprio service worker de outro caminho).
  expect((await request.get('/icons/../server.mjs')).status()).toBe(404);
  expect(JSON.parse(readFileSync(new URL('../../manifest.webmanifest', import.meta.url), 'utf8')).icons).toEqual(manifest.icons);
});
