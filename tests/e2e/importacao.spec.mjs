// Importação de backup JSON e do CSV do GameEye (fixtures/gameeye.csv, com dados inventados).
import { fileURLToPath } from 'node:url';
import { expect, game, openApp, remoteGames, test, useTool } from './helpers.mjs';

const GAMEEYE_CSV = fileURLToPath(new URL('./fixtures/gameeye.csv', import.meta.url));
const jsonFile = (games) => ({
  name: 'backup.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ app: 'Rey Collection', version: 1, games })),
});
const summary = async (page) => (await remoteGames(page)).map((g) => `${g.id}:${g.title}`);

async function chooseFile(page, file) {
  // Zera o campo, para o mesmo arquivo poder ser escolhido de novo.
  await page.evaluate(() => { document.querySelector('#import-file').value = ''; });
  // O botão Importar do perfil abre o seletor de arquivos.
  const chooser = page.waitForEvent('filechooser');
  await useTool(page, 'import');
  await (await chooser).setFiles(file);
  await expect(page.locator('#import-dialog')).toHaveAttribute('open');
}

test('backup JSON: Esc cancela, mesclar fica com a versão mais nova e substituir troca tudo', async ({ page }) => {
  await openApp(page);
  const base = await remoteGames(page);
  const backup = [
    { ...base.find((g) => g.id === 'a'), title: 'Zelda (versão do backup, mais nova)', updatedAt: Date.now() + 60000 },
    { ...base.find((g) => g.id === 'bb'), title: 'Elden Ring (versão antiga)', updatedAt: 1 },
    { id: 'novo-backup', title: 'Jogo só do backup', platform: 'PC', status: 'Quero jogar' },
    { title: '' },
  ];
  await chooseFile(page, jsonFile(backup));
  await expect(page.locator('#import-dialog-copy')).toContainText('tem 3 jogos (1 item inválido ignorado)');
  await page.keyboard.press('Escape');
  await expect(page.locator('#import-dialog')).not.toHaveAttribute('open');
  expect(await remoteGames(page)).toEqual(base);

  await chooseFile(page, jsonFile(backup));
  await page.click('#import-dialog [value="merge"]');
  await expect(page.locator('#toast')).toHaveText('1 jogo novo e 1 atualizado. 1 item inválido ignorado.');
  const merged = await summary(page);
  expect(merged).toHaveLength(base.length + 1);
  expect(merged).toEqual(expect.arrayContaining(['a:Zelda (versão do backup, mais nova)', 'bb:Elden Ring', 'novo-backup:Jogo só do backup']));

  await chooseFile(page, jsonFile(backup.slice(2)));
  await page.click('#import-dialog [value="replace"]');
  await expect(page.locator('#toast')).toHaveText('1 jogo importado. 1 item inválido ignorado.');
  expect(await summary(page)).toEqual(['novo-backup:Jogo só do backup']);
});

test('CSV do GameEye: pula o que já foi cadastrado, ignora consoles e não duplica ao importar de novo', async ({ page }) => {
  await openApp(page, 'colecao', { games: [game('manual-dread', 'Metroid Dread', 'Nintendo Switch'), game('hades', 'Hades', 'PC')] });
  await chooseFile(page, GAMEEYE_CSV);
  await expect(page.locator('#import-dialog-copy')).toContainText('O arquivo do GameEye tem 5 jogos (1 console ou acessório ignorado)');
  await page.click('#import-dialog [value="merge"]');
  await expect(page.locator('#toast')).toHaveText('4 jogos novos e 0 atualizados do GameEye. 1 jogo já cadastrado pulado; 1 console ou acessório ignorado.');
  const games = await remoteGames(page);
  expect(games).toHaveLength(6);
  expect(games.filter((g) => g.title === 'Metroid Dread')).toHaveLength(1);
  const copies = games.filter((g) => g.title === 'Plataforma Teste');
  expect(copies.map((g) => g.digital).sort()).toEqual([false, true]);
  expect(games.find((g) => g.title === 'RPG Azul')).toMatchObject({ platform: 'Xbox 360', status: 'Quero jogar', date: '2026-10-30' });
  expect(games.find((g) => g.title === 'RPG Azul').notes).toBe('Importado do GameEye · Região: Reino Unido · Caixa amassada');
  expect(games.find((g) => g.title === 'Desejo Teste')).toMatchObject({ platform: 'PlayStation 5', wishlist: true });

  await chooseFile(page, GAMEEYE_CSV);
  await page.click('#import-dialog [value="merge"]');
  await expect(page.locator('#toast')).toContainText('Nada a importar');
  expect(await remoteGames(page)).toHaveLength(6);

  await chooseFile(page, GAMEEYE_CSV);
  await page.click('#import-dialog [value="replace"]');
  await expect(page.locator('#toast')).toHaveText('5 jogos importados do GameEye. 1 console ou acessório ignorado.');
  expect(await remoteGames(page)).toHaveLength(5);
});

test('exportar pelo perfil baixa o backup com toda a coleção', async ({ page }) => {
  await openApp(page);
  const download = page.waitForEvent('download');
  await useTool(page, 'export');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.json$/);
  const backup = JSON.parse(await (await file.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString('utf8')));
  expect(backup.games.map((g) => g.id).sort()).toEqual((await remoteGames(page)).map((g) => g.id).sort());
  await expect(page.locator('#account-dialog')).not.toHaveAttribute('open');
});
