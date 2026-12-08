// Testes das regras de dados e de formatação. Rode com: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinWithinLimit, shortTitle, slug, todayLocal } from '../js/format.js';
import { canonicalPlatform, formPlatformGroups, platformChoice, platformFamily, platformType } from '../js/platforms.js';
import { platformIcon } from '../js/icons.js';
import { applyLocalChanges, captureGames, coverFields, coverSrc, coverUrl, findDuplicate, hasCover, isCoverUrl, looseTitleMatch, mergeByNewest, mergeImport, normalizeGame, normalizeGames, pickCover, revertOperation, sourceLabel } from '../js/model.js';

const game = (id, extra = {}) => ({ id, title: `Jogo ${id}`, updatedAt: 1, ...extra });

test('normalizeGame descarta itens sem título e corrige campos inválidos', () => {
  assert.equal(normalizeGame(null), null);
  assert.equal(normalizeGame({ id: 'a', title: '   ' }), null);
  const g = normalizeGame({ id: 'a', title: ' Zelda ', status: 'x', rating: 11, price: -5, date: '2024-13', coverImage: '../x', igdbId: '7' });
  assert.equal(g.title, 'Zelda');
  assert.equal(g.status, 'Quero jogar');
  assert.equal(g.rating, '');
  assert.equal(g.price, 0);
  assert.equal(g.date, '');
  assert.equal(g.coverImage, null);
  assert.equal(g.igdbId, 7);
  assert.equal(normalizeGame({ title: 'X', rating: 0 }).rating, 0);
  assert.equal(normalizeGame({ title: 'X' }).platform, 'Outro');
  assert.equal(normalizeGame({ title: 'X' }).digital, false);
  assert.equal(normalizeGame({ title: 'X', digital: true }).digital, true);
});

test('normalizeGame unifica nomes antigos de plataforma', () => {
  const platformOf = (platform) => normalizeGame({ id: 'a', title: 'X', platform }).platform;
  assert.equal(platformOf('Sega Mega Drive/Genesis'), 'Mega Drive/Genesis');
  assert.equal(platformOf('PC (Microsoft Windows)'), 'PC');
  assert.equal(platformOf('SNES'), 'Super Nintendo Entertainment System');
  assert.equal(platformOf('Nintendo Switch 2'), 'Nintendo Switch 2');
  assert.equal(platformOf('Mac'), 'Mac');
  assert.equal(platformOf('Outro'), 'Outro');
});

test('normalizeGames remove ids repetidos mantendo o primeiro', () => {
  const list = normalizeGames([game('a', { title: 'Primeiro' }), game('a', { title: 'Segundo' }), game('b')]);
  assert.deepEqual(list.map((g) => g.title), ['Primeiro', 'Jogo b']);
  assert.deepEqual(normalizeGames('não é lista'), []);
});

test('mergeByNewest fica com a versão mais recente e, no empate, com a preferida', () => {
  const merged = mergeByNewest(
    [game('a', { updatedAt: 5, title: 'local novo' }), game('b', { updatedAt: 1, title: 'local' }), game('c')],
    [game('a', { updatedAt: 2, title: 'conta' }), game('b', { updatedAt: 1, title: 'conta' })],
  );
  const byId = Object.fromEntries(merged.map((g) => [g.id, g.title]));
  assert.deepEqual(byId, { a: 'local novo', b: 'conta', c: 'Jogo c' });
});

test('mergeImport adiciona novos, atualiza só versões mais recentes e não apaga nada', () => {
  const current = [game('a', { updatedAt: 5, title: 'atual a' }), game('b', { updatedAt: 5, title: 'atual b' }), game('c')];
  const imported = [game('a', { updatedAt: 9, title: 'arquivo a' }), game('b', { updatedAt: 2, title: 'arquivo b' }), game('n', { title: 'novo' })];
  const result = mergeImport(current, imported);
  assert.deepEqual(result.games.map((g) => g.title), ['novo', 'arquivo a', 'atual b', 'Jogo c']);
  assert.deepEqual(result.added, ['n']);
  assert.deepEqual(result.updated, ['a']);
  assert.deepEqual(mergeImport(current, [game('c')]).added, []);
});

test('findDuplicate acha o mesmo jogo na mesma plataforma', () => {
  const games = [
    game('a', { title: 'Pokémon Red', platform: 'Game Boy' }),
    game('b', { title: 'Hades', platform: 'PC', igdbId: 113112 }),
  ];
  assert.equal(findDuplicate(games, game('n', { title: 'pokemon  red!', platform: 'Game Boy' }))?.id, 'a');
  assert.equal(findDuplicate(games, game('n', { title: 'Hades (Edição Física)', platform: 'PC', igdbId: 113112 }))?.id, 'b');
  assert.equal(findDuplicate(games, game('n', { title: 'Pokémon Red', platform: 'Nintendo Switch' })), null);
  assert.equal(findDuplicate(games, game('a', { title: 'Pokémon Red', platform: 'Game Boy' })), null);
  // Cópia digital de um jogo que você tem em mídia física não é repetição.
  assert.equal(findDuplicate(games, game('n', { title: 'Hades', platform: 'PC', digital: true })), null);
});

test('pickCover só aceita o resultado com o mesmo título e com capa', () => {
  const results = [
    { id: 1, name: 'The Legend of Zelda: Echoes of Wisdom Demo', coverImage: 'aaa' },
    { id: 2, name: 'The Legend of Zelda: Echoes of Wisdom', coverImage: null },
    { id: 3, name: 'The Legend of Zelda: Echoes of Wisdom', coverImage: 'co8abc' },
  ];
  assert.equal(pickCover('Legend of Zelda: Echoes of Wisdom', results)?.id, 3);
  assert.equal(pickCover('pokemon sword', [{ id: 4, name: 'Pokémon Sword', coverImage: 'co1' }])?.id, 4);
  assert.equal(pickCover('Cuphead: Physical Edition', [{ id: 5, name: 'Cuphead', coverImage: 'co2' }]), null);
  assert.equal(pickCover('X', undefined), null);
  // Dois jogos com o mesmo nome e capas diferentes (original e remake): não é um resultado claro.
  const twins = [{ id: 7, name: 'Resident Evil 4', coverImage: 'co2005' }, { id: 8, name: 'Resident Evil 4', coverImage: 'co2023' }];
  assert.equal(pickCover('Resident Evil 4', twins), null);
  // Mesmo nome e mesma capa (resultado repetido): vale o primeiro.
  assert.equal(pickCover('Resident Evil 4', [twins[0], { ...twins[0], id: 9 }])?.id, 7);
  assert.equal(coverUrl('co1'), 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.jpg');
});

test('applyLocalChanges reaplica edições, inclusões e exclusões sobre o banco', () => {
  const remote = [game('a', { title: 'remoto' }), game('b'), game('x', { title: 'de outro dispositivo' })];
  const local = [game('a', { title: 'editado' }), game('n', { title: 'novo' })];
  const result = applyLocalChanges(remote, local, new Set(['a', 'n']), new Set(['b']));
  assert.deepEqual(result.map((g) => g.title), ['novo', 'editado', 'de outro dispositivo']);
});

// Simula commit(): retrata os jogos antes e depois da operação e desfaz.
function undo(before, after, ids) {
  return revertOperation(after, captureGames(before, ids), captureGames(after, ids));
}

test('revertOperation desfaz edição, inclusão e exclusão', () => {
  const [a, b, c] = [game('a'), game('b'), game('c')];
  const edited = { ...b, title: 'editado' };
  assert.deepEqual(undo([a, b, c], [a, edited, c], ['b']).games, [a, b, c]);
  assert.deepEqual(undo([a, b], [game('n'), a, b], ['n']).games, [a, b]);
  const result = undo([a, b, c], [a, c], ['b']);
  assert.deepEqual(result.games, [a, b, c]);
  assert.deepEqual(result.reverted, ['b']);
});

test('revertOperation preserva um jogo alterado de novo depois da operação', () => {
  const a = game('a');
  const editedA = { ...a, title: 'primeira edição' };
  const editedAgain = { ...a, title: 'segunda edição' };
  const result = revertOperation([editedAgain], captureGames([a], ['a']), captureGames([editedA], ['a']));
  assert.deepEqual(result.games, [editedAgain]);
  assert.deepEqual(result.reverted, []);
});

test('canonicalPlatform usa o nome da lista de consoles e não confunde nomes parecidos', () => {
  assert.equal(canonicalPlatform('PC (Microsoft Windows)'), 'PC');
  assert.equal(canonicalPlatform('PC Engine'), 'TurboGrafx-16/PC Engine');
  assert.equal(canonicalPlatform('Nintendo Switch 2'), 'Nintendo Switch 2');
  assert.equal(canonicalPlatform('Switch 2'), 'Nintendo Switch 2');
  assert.equal(canonicalPlatform('Nintendo Switch'), 'Nintendo Switch');
  assert.equal(canonicalPlatform('Sega Mega Drive/Genesis'), 'Mega Drive/Genesis');
  assert.equal(canonicalPlatform('Xbox Series X/S'), 'Xbox Series X|S');
  assert.equal(canonicalPlatform('Mac'), 'Mac');
  // Nomes com o fabricante na frente, como os do GameEye.
  assert.equal(canonicalPlatform('Sony PlayStation 5'), 'PlayStation 5');
  assert.equal(canonicalPlatform('Sony PlayStation'), 'PlayStation');
  assert.equal(canonicalPlatform('Microsoft Xbox 360'), 'Xbox 360');
  assert.equal(canonicalPlatform('Sega Saturn'), 'Sega Saturn');
  assert.equal(canonicalPlatform('Nintendo 64'), 'Nintendo 64');
  assert.equal(canonicalPlatform('Sony Xperia'), 'Sony Xperia');
});

test('platformChoice: Switch 2 não vira Switch e jogo multiplataforma pede escolha', () => {
  assert.deepEqual(platformChoice(['Nintendo Switch 2']), { value: 'Nintendo Switch 2', options: ['Nintendo Switch 2'] });
  assert.deepEqual(platformChoice(['Nintendo Switch', 'Nintendo Switch 2']), { value: '', options: ['Nintendo Switch', 'Nintendo Switch 2'] });
  assert.equal(platformChoice(['Nintendo Switch', 'Nintendo Switch 2'], 'Nintendo Switch 2').value, 'Nintendo Switch 2');
  assert.equal(platformChoice(['PC (Microsoft Windows)', 'PlayStation 5', 'Nintendo Switch'], '').value, '');
  assert.equal(platformChoice(['PC (Microsoft Windows)', 'PlayStation 2'], 'Dreamcast').value, '');
  assert.deepEqual(platformChoice(['PC (Microsoft Windows)', 'Windows']), { value: 'PC', options: ['PC'] });
  assert.deepEqual(platformChoice([]), { value: '', options: [] });
});

test('formPlatformGroups lista Switch 2 e começa pela geração mais nova', () => {
  const groups = formPlatformGroups();
  assert.equal(groups[0][0], '9ª geração');
  assert.ok(groups[0][1].includes('Nintendo Switch 2'));
  assert.deepEqual(groups.at(-1), ['Outras', ['PC', 'Outro']]);
  const all = groups.flatMap(([, names]) => names);
  assert.equal(new Set(all).size, all.length);
});

test('platformType classifica o aparelho para escolher o ícone', () => {
  const cases = {
    'PlayStation 5': 'console', 'Xbox Series X|S': 'console', 'Nintendo GameCube': 'console',
    'Super Nintendo Entertainment System': 'retro', 'Sega Mega Drive/Genesis': 'retro',
    'Game Boy': 'portatil', 'PlayStation Vita': 'portatil-horizontal', 'Nintendo 3DS': 'duas-telas',
    'Nintendo Switch': 'hibrido', 'Nintendo Switch 2': 'hibrido',
    PC: 'pc', 'PC (Microsoft Windows)': 'pc', Mac: 'pc', iOS: 'celular', Outro: 'outro', Arcade: 'outro', '': 'outro',
  };
  for (const [platform, type] of Object.entries(cases)) assert.equal(platformType(platform), type, platform);
});

test('platformFamily escolhe a cor da faixa do cartão', () => {
  const cases = {
    'Nintendo Switch 2': 'nintendo', 'Game Boy': 'nintendo', 'Super Nintendo Entertainment System': 'nintendo', 'Wii U': 'nintendo', 'Nintendo 3DS': 'nintendo',
    'PlayStation 5': 'playstation', 'Sony PlayStation': 'playstation', 'PlayStation Vita': 'playstation', 'PlayStation Portable': 'playstation',
    'Xbox 360': 'xbox', 'Xbox Series X|S': 'xbox', 'Mega Drive/Genesis': 'sega', Dreamcast: 'sega', 'Sega Game Gear': 'sega',
    PC: 'pc', Mac: 'pc', 'TurboGrafx-16/PC Engine': 'outro', 'Neo Geo': 'outro', Outro: 'outro',
  };
  for (const [platform, family] of Object.entries(cases)) assert.equal(platformFamily(platform), family, platform);
});

test('platformIcon gera um SVG decorativo para qualquer plataforma', () => {
  const svg = platformIcon('Nintendo Switch 2', 'extra');
  assert.match(svg, /^<svg class="platform-icon extra" data-type="hibrido"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.match(platformIcon('Plataforma desconhecida'), /data-type="outro"/);
});

test('funções de formatação', () => {
  assert.equal(todayLocal(new Date(2024, 0, 5, 23, 30)), '2024-01-05');
  assert.equal(slug('Quero jogar'), 'Quero-jogar');
  assert.equal(shortTitle('The Legend of Zelda: Tears'), 'The Legend of');
  assert.equal(joinWithinLimit(['Ação', 'Aventura', 'RPG'], 14), 'Ação, Aventura');
});

test('normalizeGame guarda finishedAt só para jogos finalizados e com data válida', () => {
  assert.equal(normalizeGame({ title: 'A', status: 'Finalizado', finishedAt: '2026-03-04' }).finishedAt, '2026-03-04');
  assert.equal(normalizeGame({ title: 'A', status: 'Finalizado', finishedAt: '2026-3-4' }).finishedAt, '');
  assert.equal(normalizeGame({ title: 'A', status: 'Jogando', finishedAt: '2026-03-04' }).finishedAt, '');
  assert.equal(normalizeGame({ title: 'A', status: 'Finalizado' }).finishedAt, '');
});

test('pickCover tolera algarismos romanos, "&" e a série encurtada, mas prefere o título exato', () => {
  assert.equal(pickCover('Final Fantasy 7', [{ id: 1, name: 'Final Fantasy VII', coverImage: 'ff7' }])?.id, 1);
  assert.equal(pickCover('Ratchet and Clank', [{ id: 2, name: 'Ratchet & Clank', coverImage: 'rc' }])?.id, 2);
  assert.equal(pickCover('Zelda: A Link Between Worlds', [{ id: 3, name: 'The Legend of Zelda: A Link Between Worlds', coverImage: 'albw' }])?.id, 3);
  // Exato vence o parecido: "Mega Man X" não vira "Mega Man 10".
  assert.equal(pickCover('Mega Man X', [{ id: 4, name: 'Mega Man 10', coverImage: 'mm10' }, { id: 5, name: 'Mega Man X', coverImage: 'mmx' }])?.id, 5);
  // Dois parecidos com capas diferentes: não é um resultado claro.
  assert.equal(pickCover('Street Fighter 2', [{ id: 6, name: 'Street Fighter II', coverImage: 'a' }, { id: 7, name: 'Street Fighter II', coverImage: 'b' }]), null);
  // Edições continuam diferentes do jogo base; subtítulo diferente não bate.
  assert.equal(pickCover('Cuphead: Physical Edition', [{ id: 8, name: 'Cuphead', coverImage: 'c' }]), null);
  assert.equal(looseTitleMatch('Zelda: Breath of the Wild', 'The Legend of Zelda: Tears of the Kingdom'), false);
  assert.equal(looseTitleMatch('Final Fantasy', 'Dissidia Final Fantasy'), false);
  assert.equal(looseTitleMatch('Mario: Odyssey', 'Super Mario Odyssey'), false);
});

test('normalizeGame guarda a capa e os ids de outras fontes, só com valores válidos', () => {
  const g = normalizeGame({
    title: 'Hades', coverUrl: 'https://cdn.thegamesdb.net/images/original/boxart/front/1-1.jpg', coverSource: 'tgdb',
    sources: { tgdb: 1234, rawg: 'hades', 'Inválido!': 1, vazio: '', objeto: { a: 1 } },
  });
  assert.equal(g.coverUrl, 'https://cdn.thegamesdb.net/images/original/boxart/front/1-1.jpg');
  assert.equal(g.coverSource, 'tgdb');
  assert.deepEqual(g.sources, { tgdb: 1234, rawg: 'hades' });
  // Jogos antigos, sem os campos, recebem os valores vazios.
  const old = normalizeGame({ title: 'Antigo' });
  assert.deepEqual([old.coverUrl, old.coverSource, old.sources], [null, null, {}]);
  // Só https; sem coverUrl válida, a fonte também é descartada.
  for (const url of ['http://x.com/a.jpg', 'javascript:alert(1)', 'capa.jpg', `https://x.com/${'a'.repeat(500)}`]) {
    assert.equal(isCoverUrl(url), false, url);
    assert.deepEqual(normalizeGame({ title: 'X', coverUrl: url, coverSource: 'tgdb' }).coverSource, null);
  }
  assert.equal(normalizeGame({ title: 'X', coverUrl: 'https://x.com/a.jpg', coverSource: 'TGDB inválida' }).coverSource, null);
  assert.deepEqual(normalizeGame({ title: 'X', sources: ['a'] }).sources, {});
});

test('hasCover vale para a capa da IGDB e para a de outra fonte', () => {
  assert.equal(hasCover({ coverImage: 'co1abc' }), true);
  assert.equal(hasCover({ coverUrl: 'https://x.com/a.jpg' }), true);
  assert.equal(hasCover({ coverImage: null, coverUrl: null }), false);
  assert.equal(hasCover({ coverUrl: 'http://x.com/a.jpg' }), false);
});

test('coverSrc prefere a capa da IGDB e aceita a de outra fonte só com https', () => {
  assert.equal(coverSrc({ coverImage: 'co1', coverUrl: 'https://x.com/a.jpg' }, 't_cover_small'), coverUrl('co1', 't_cover_small'));
  assert.equal(coverSrc({ coverImage: null, coverUrl: 'https://x.com/a.jpg' }), 'https://x.com/a.jpg');
  assert.equal(coverSrc({ coverUrl: 'javascript:alert(1)' }), null);
  assert.equal(coverSrc(null), null);
  assert.equal(sourceLabel('tgdb'), 'TheGamesDB');
  assert.equal(sourceLabel(undefined), 'IGDB');
});

test('coverFields: IGDB dá capa e vínculo; outra fonte dá coverUrl e o id em sources, nunca em igdbId', () => {
  const tgdb = { id: 53, name: 'Sonic', coverImage: null, coverUrl: 'https://cdn.thegamesdb.net/images/thumb/boxart/front/53-1.jpg', source: 'tgdb' };
  assert.deepEqual(coverFields({ id: 1, coverImage: 'co1', source: 'igdb' }), { coverImage: 'co1', coverUrl: null, coverSource: null, igdbId: 1 });
  // Resultado de uma função antiga (sem source) é da IGDB; um jogo já vinculado mantém o vínculo.
  assert.deepEqual(coverFields({ id: 1, coverImage: 'co1' }, { igdbId: 9 }).igdbId, 9);
  const fields = coverFields(tgdb, { igdbId: 9, sources: { rawg: 'sonic' } });
  assert.deepEqual(fields, { coverImage: null, coverUrl: tgdb.coverUrl, coverSource: 'tgdb', sources: { rawg: 'sonic', tgdb: 53 } });
  assert.equal('igdbId' in fields, false);
});

test('pickCover aceita a capa de outra fonte', () => {
  const tgdb = { id: 53, name: 'Sonic the Hedgehog', coverImage: null, coverUrl: 'https://cdn.thegamesdb.net/a.jpg', source: 'tgdb' };
  assert.equal(pickCover('Sonic the Hedgehog', [tgdb, { ...tgdb, id: 54, coverUrl: null }])?.id, 53);
  assert.equal(pickCover('Sonic the Hedgehog', [tgdb, { ...tgdb, id: 55, coverUrl: 'https://cdn.thegamesdb.net/b.jpg' }]), null);
});
