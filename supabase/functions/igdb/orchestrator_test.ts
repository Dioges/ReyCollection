// Testes do orquestrador (fallback entre fontes e disjuntor), com fontes e disjuntor falsos.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import type { Availability, Health } from './health.ts';
import { ALL_UNAVAILABLE, NoProviderError, NOT_CONFIGURED, searchIsEmpty, withFallback } from './orchestrator.ts';
import { type GameResult, type Provider, ProviderError } from './providers/types.ts';

const result = (name: string, source: string): GameResult => ({
  id: 1, name, first_release_date: null, genres: [], platforms: [], coverImage: null, summary: '', source,
});

// Fonte falsa: devolve a lista pedida ou lança o erro pedido; conta quantas vezes foi chamada.
function provider(name: string, behavior: GameResult[] | Error, extra: Partial<Provider> = {}) {
  const fake = {
    name,
    dailyCap: null,
    calls: 0,
    configured: () => true,
    search: async () => {
      fake.calls++;
      if (behavior instanceof Error) throw behavior;
      return behavior;
    },
    ...extra,
  };
  return fake;
}

// Disjuntor falso: availability diz o que acquire responde por fonte; reports guarda o que foi registrado.
function fakeHealth(availability: Record<string, Availability> = {}) {
  const reports: [string, boolean, number | undefined][] = [];
  const health: Health = {
    acquire: async (name) => availability[name] ?? 'ok',
    report: async (name, ok, blockSeconds) => {
      reports.push([name, ok, blockSeconds]);
    },
  };
  return { health, reports };
}

const search = (list: Provider[], health: Health) => withFallback<GameResult[]>(list, health, (p) => p.search!({
  query: 'hades', platform: '', genre: '', versions: false, limit: 12,
}), { supports: (p) => Boolean(p.search), isEmpty: (games) => !games.length });

Deno.test('a primeira fonte que responde fica com a consulta; as outras nem são chamadas', async () => {
  const first = provider('igdb', [result('Hades', 'igdb')]);
  const second = provider('rawg', [result('Hades', 'rawg')]);
  const { health, reports } = fakeHealth();
  const { result: games, source } = await search([first, second], health);
  assertEquals([source, games[0].source, second.calls], ['igdb', 'igdb', 0]);
  assertEquals(reports, [['igdb', true, undefined]]);
});

Deno.test('uma fonte com falha passa a vez para a próxima, e a falha é registrada', async () => {
  const first = provider('igdb', new ProviderError('fora do ar', 'unavailable'));
  const second = provider('rawg', [result('Hades', 'rawg')]);
  const { health, reports } = fakeHealth();
  const { source } = await search([first, second], health);
  assertEquals(source, 'rawg');
  assertEquals(reports, [['igdb', false, undefined], ['rawg', true, undefined]]);
});

Deno.test('o limite da própria fonte a desliga pelo tempo que ela pediu', async () => {
  const first = provider('igdb', new ProviderError('limite', 'limit', 30));
  const second = provider('rawg', [result('Hades', 'rawg')]);
  const { health, reports } = fakeHealth();
  await search([first, second], health);
  assertEquals(reports[0], ['igdb', false, 30]);
  // Sem o tempo pedido, um minuto.
  const { health: other, reports: otherReports } = fakeHealth();
  await search([provider('igdb', new ProviderError('limite', 'limit')), second], other);
  assertEquals(otherReports[0], ['igdb', false, 60]);
});

Deno.test('fontes desligadas pelo disjuntor ou sem cota no dia são puladas sem serem chamadas', async () => {
  const first = provider('igdb', [result('Hades', 'igdb')]);
  const second = provider('tgdb', [result('Hades', 'tgdb')]);
  const third = provider('rawg', [result('Hades', 'rawg')]);
  const { health } = fakeHealth({ igdb: 'blocked', tgdb: 'quota' });
  const { source } = await search([first, second, third], health);
  assertEquals([source, first.calls, second.calls], ['rawg', 0, 0]);
});

Deno.test('sem resultado numa fonte, tenta a próxima; se nenhuma achar, devolve o vazio', async () => {
  const first = provider('igdb', []);
  const second = provider('rawg', [result('Hades', 'rawg')]);
  const { health } = fakeHealth();
  assertEquals((await search([first, second], health)).source, 'rawg');
  const { result: games, source } = await search([provider('igdb', []), provider('rawg', [])], health);
  assertEquals([games, source], [[], 'igdb']);
});

Deno.test('fontes sem chave ou sem a ação pedida não entram; sem nenhuma, pede para configurar', async () => {
  const unconfigured = provider('igdb', [result('Hades', 'igdb')], { configured: () => false });
  const withoutSearch = provider('tgdb', [], { search: undefined });
  const { health } = fakeHealth();
  await assertRejects(() => search([unconfigured, withoutSearch], health), NoProviderError, NOT_CONFIGURED);
  assertEquals(unconfigured.calls, 0);
});

Deno.test('nenhuma fonte respondeu: a mensagem é a do último erro, ou a genérica', async () => {
  const { health } = fakeHealth();
  const failing = [provider('igdb', new ProviderError('A IGDB limitou as pesquisas', 'limit')), provider('rawg', new TypeError('rede'))];
  await assertRejects(() => search(failing, health), NoProviderError, 'rede');
  await assertRejects(() => search([provider('igdb', new ProviderError('A IGDB limitou as pesquisas', 'limit'))], health), NoProviderError, 'A IGDB limitou as pesquisas');
  const { health: allBlocked } = fakeHealth({ igdb: 'blocked' });
  await assertRejects(() => search([provider('igdb', [])], allBlocked), NoProviderError, ALL_UNAVAILABLE);
});

Deno.test('pesquisa de capas: jogos sem capa contam como vazio e passam a vez; a capa de outra fonte vale', async () => {
  const noCover = provider('igdb', [result('Sonic', 'igdb')]);
  const withUrl = provider('tgdb', [{ ...result('Sonic', 'tgdb'), coverUrl: 'https://cdn.thegamesdb.net/a.jpg' }]);
  const { health } = fakeHealth();
  const covers = (list: Provider[], forCovers: boolean) => withFallback<GameResult[]>(list, health, (p) => p.search!({
    query: 'sonic', platform: '', genre: '', versions: false, limit: 12,
  }), { supports: (p) => Boolean(p.search), isEmpty: searchIsEmpty(forCovers) });
  assertEquals((await covers([noCover, withUrl], true)).source, 'tgdb');
  // Na pesquisa comum, um jogo sem capa é resultado: a segunda fonte nem é chamada.
  withUrl.calls = 0;
  assertEquals((await covers([noCover, withUrl], false)).source, 'igdb');
  assertEquals(withUrl.calls, 0);
  assertEquals(searchIsEmpty(true)([{ ...result('Hades', 'igdb'), coverImage: 'co1' }]), false);
});
