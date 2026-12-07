// Testes da importação do CSV do GameEye. O CSV abaixo é inventado, mas segue o formato real do app,
// inclusive as irregularidades (espaço depois da vírgula, "?", "-1.0", "Missing Field").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameEyeDate, gameEyeToGames, isGameEyeCsv, parseCsv, splitEdition } from '../js/gameye.js';
import { mergeImport, normalizeGames, skipRegistered } from '../js/model.js';

const HEADER = 'Platform,Category,UserRecordType,Title,Country,ReleaseType,Publisher,Developer,Genre,CreatedAt,Ownership,PriceLoose,PriceCIB,PriceNew,YourPrice,PricePaid,PriceSold,ItemCondition,BoxCondition,ManualCondition,OtherCondition,Notes,Tags,metacritic';
const row = (platform, category, type, title, country, genre, created, ownership, metacritic = '0', notes = '') =>
  `"${platform}","${category}","${type}","${title}","${country}","Official","Editora","Estúdio","${genre}","${created}","${ownership}","10.00","20.00","30.00","30.00","0.0","0.0","?","?","?","?","${notes}","","${metacritic}"`;
const CSV = `﻿${[
  HEADER,
  row('Nintendo Switch', 'Games', 'Owned', 'Jogo de Teste [Day One Edition]', 'United States of America', 'Action, RPG', '4 Jun 2024', 'New', '90'),
  row('Nintendo Switch', 'Games', 'Owned', 'Plataforma Teste', 'United States of America', 'Platformer', '4 Jun 2024', 'Digital'),
  row('Nintendo Switch', 'Games', 'Owned', 'Plataforma Teste', 'United States of America', 'Platformer', '17 Oct 2024', 'New'),
  row('Microsoft Xbox 360', 'Games', 'Owned', 'RPG Azul', 'United States of America', 'RPG', '30 Oct 2026', 'New'),
  row('Microsoft Xbox 360', 'Games', 'Owned', 'RPG Azul', 'United Kingdom', 'RPG', '30 Oct 2026', 'New'),
  row('Sony PlayStation 5', 'Games', 'Wishlist', 'Desejo, ""o jogo""', 'Brazil', 'Missing Field', '16 Apr 2026', 'New', '0', 'linha 1\nlinha 2'),
  row('Sony PlayStation 5', 'Systems', 'Owned', 'Console Teste', 'United States of America', 'Missing Field', '20 Jan 2025', 'New'),
  row('Nintendo Switch', 'Controllers', 'Owned', 'Controle Teste', 'United States of America', 'Missing Field', '4 Jun 2024', 'New'),
].join('\r\n').replace('"10.00","20.00"', '"-1.0", "-1.0"')}\r\n`;

test('parseCsv lida com aspas, vírgulas, quebras de linha, BOM e espaço antes de campo entre aspas', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","diz ""oi"""\n"l1\nl2", "z"\n\n'), [['a', 'b'], ['x, y', 'diz "oi"'], ['l1\nl2', 'z']]);
  assert.deepEqual(parseCsv('1,,3'), [['1', '', '3']]);
});

test('isGameEyeCsv reconhece o cabeçalho do GameEye', () => {
  assert.equal(isGameEyeCsv(CSV), true);
  assert.equal(isGameEyeCsv('{"games": []}'), false);
  assert.equal(isGameEyeCsv('title,platform\nZelda,Switch'), false);
});

test('gameEyeDate e splitEdition', () => {
  assert.equal(gameEyeDate('4 Jun 2024'), '2024-06-04');
  assert.equal(gameEyeDate('22 Nov 2024'), '2024-11-22');
  assert.equal(gameEyeDate('31 Feb 2024'), '');
  assert.equal(gameEyeDate('?'), '');
  assert.deepEqual(splitEdition('Silent Hill f [Day One Edition]'), { name: 'Silent Hill f', edition: 'Day One Edition' });
  assert.deepEqual(splitEdition('Hades'), { name: 'Hades', edition: '' });
});

test('gameEyeToGames converte só os jogos, com plataforma, mídia, lista de desejos e observações', () => {
  const { games, notGames, invalid } = gameEyeToGames(CSV);
  assert.equal(notGames, 2);
  assert.equal(invalid, 0);
  const list = normalizeGames(games);
  assert.equal(list.length, 6);
  const [first, digital, physical, us, uk, wish] = list;
  assert.equal(first.title, 'Jogo de Teste');
  assert.equal(first.platform, 'Nintendo Switch');
  assert.equal(first.date, '2024-06-04');
  assert.equal(first.genre, 'Action, RPG');
  assert.equal(first.status, 'Quero jogar');
  assert.equal(first.price, 0);
  assert.equal(first.notes, 'Importado do GameEye · Edição: Day One Edition · Região: EUA · Metacritic 90');
  assert.equal(digital.digital, true);
  assert.equal(physical.digital, false);
  assert.notEqual(digital.id, physical.id);
  assert.equal(us.platform, 'Xbox 360');
  assert.notEqual(us.id, uk.id);
  assert.match(uk.notes, /Região: Reino Unido/);
  assert.equal(wish.wishlist, true);
  assert.equal(wish.platform, 'PlayStation 5');
  assert.equal(wish.title, 'Desejo, "o jogo"');
  assert.equal(wish.genre, '');
  assert.match(wish.notes, /Região: Brasil · linha 1\nlinha 2$/);
});

test('importar o mesmo CSV de novo não duplica nem desfaz edições', () => {
  const first = normalizeGames(gameEyeToGames(CSV).games);
  assert.deepEqual(normalizeGames(gameEyeToGames(CSV).games).map((g) => g.id), first.map((g) => g.id));
  const edited = first.map((g, i) => (i === 0 ? { ...g, status: 'Finalizado', updatedAt: Date.now() } : g));
  const again = mergeImport(edited, normalizeGames(gameEyeToGames(CSV).games));
  assert.deepEqual(again.added, []);
  assert.deepEqual(again.updated, []);
  assert.equal(again.games[0].status, 'Finalizado');
});

test('skipRegistered pula jogos já cadastrados à mão, mas não cópias de uma importação anterior', () => {
  const imported = normalizeGames(gameEyeToGames(CSV).games);
  const manual = { id: 'game-1', title: 'rpg azul', platform: 'Xbox 360', digital: false, updatedAt: 1 };
  const { games, skipped } = skipRegistered([manual], imported, (g) => g.id.startsWith('gameeye-'));
  assert.deepEqual(skipped.map((g) => g.title), ['RPG Azul', 'RPG Azul']);
  assert.equal(games.length, 4);
  // Depois de importado, as duas cópias de "RPG Azul" (EUA e Reino Unido) não se pulam entre si.
  const again = skipRegistered(imported, imported, (g) => g.id.startsWith('gameeye-'));
  assert.equal(again.skipped.length, 0);
});
