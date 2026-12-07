import assert from 'node:assert/strict';
import test from 'node:test';
import { collectionStats, describeMonths, monthsToClear, NO_DATE } from '../js/stats.js';

const g = (extra) => ({ wishlist: false, digital: false, price: 0, rating: '', status: 'Quero jogar', date: '', finishedAt: '', platform: 'PC', ...extra });

test('collectionStats agrupa gastos por ano e plataforma, ignorando desejos e jogos sem valor', () => {
  const stats = collectionStats([
    g({ price: 100, date: '2025-03-01', platform: 'PlayStation 5' }),
    g({ price: 50, date: '2026-01-10', platform: 'Nintendo Switch' }),
    g({ price: 30, date: '2026-05-10', platform: 'PlayStation 5' }),
    g({ price: 20, platform: 'PC' }),
    g({ price: 0, date: '2026-05-10' }),
    g({ price: 999, date: '2026-05-10', wishlist: true }),
  ], '2026-12-07');
  assert.deepEqual(stats.spendingByYear, [
    { key: '2026', total: 80, count: 2 }, { key: '2025', total: 100, count: 1 }, { key: NO_DATE, total: 20, count: 1 },
  ]);
  assert.deepEqual(stats.spendingByPlatform.map((p) => [p.key, p.total]), [['PlayStation 5', 130], ['Nintendo Switch', 50], ['PC', 20]]);
});

test('collectionStats: finalizados por ano, média das notas, mídia e fila', () => {
  const stats = collectionStats([
    g({ status: 'Finalizado', finishedAt: '2026-06-01', rating: 8 }),
    g({ status: 'Finalizado', finishedAt: '2025-12-08', rating: 9, digital: true }),
    g({ status: 'Finalizado', finishedAt: '2025-12-07' }),
    g({ status: 'Finalizado' }),
    g({ status: 'Pausado', rating: 0 }),
    g({}), g({}), g({}),
  ], '2026-12-07');
  assert.deepEqual(stats.finishedByYear, [
    { key: '2026', total: 0, count: 1 }, { key: '2025', total: 0, count: 2 }, { key: NO_DATE, total: 0, count: 1 },
  ]);
  assert.deepEqual(stats.rating, { count: 3, average: 17 / 3 });
  assert.deepEqual(stats.media, { physical: 7, digital: 1 });
  // Nos últimos 12 meses: 2026-06-01 e 2025-12-08 (2025-12-07 fica de fora). 3 na fila, 2 por ano: 18 meses.
  assert.deepEqual(stats.backlog, { queue: 3, paused: 1, finishedLastYear: 2, months: 18 });
});

test('monthsToClear e describeMonths', () => {
  assert.equal(monthsToClear(0, 0), 0);
  assert.equal(monthsToClear(5, 0), null);
  assert.equal(monthsToClear(1, 12), 1);
  assert.equal(monthsToClear(10, 4), 30);
  assert.equal(describeMonths(1), 'cerca de 1 mês');
  assert.equal(describeMonths(5), 'cerca de 5 meses');
  assert.equal(describeMonths(12), 'cerca de 1 ano');
  assert.equal(describeMonths(14), 'cerca de 1 ano e 2 meses');
  assert.equal(describeMonths(36), 'cerca de 3 anos');
});
