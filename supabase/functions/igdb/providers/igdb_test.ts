// Testes do adaptador da IGDB com um fetch falso: nada vai à Twitch nem à IGDB.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { createIgdbProvider } from './igdb.ts';
import { ProviderError } from './types.ts';

const env = (name: string) => ({ TWITCH_CLIENT_ID: 'id', TWITCH_CLIENT_SECRET: 'segredo' } as Record<string, string>)[name];
const jsonResponse = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(data), init);

// fetch falso: o token sempre funciona; as consultas à IGDB respondem com igdb(endpoint, body).
function fakeIgdb(igdb: (endpoint: string, body: string) => Response) {
  const calls: { url: string; body: string }[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body) });
    if (url.startsWith('https://id.twitch.tv/')) return jsonResponse({ access_token: `token${calls.length}`, expires_in: 3600 });
    return igdb(url.split('/v4/')[1], String(init.body));
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const params = { query: 'Ha"des', platform: '', genre: '', versions: false, limit: 12 };

Deno.test('pesquisa: converte para o formato comum, marca a fonte e reaproveita o token', async () => {
  const { calls, doFetch } = fakeIgdb(() => jsonResponse([
    { id: 1, name: 'Hades', first_release_date: 1600000000, genres: [{ name: 'RPG' }], platforms: [{ name: 'PC' }], cover: { image_id: 'co1' }, summary: 'Fuga' },
    { id: 2, name: 'Hades II' },
  ]));
  const igdb = createIgdbProvider({ env, fetch: doFetch });
  const games = await igdb.search!(params);
  assertEquals(games, [
    { id: 1, name: 'Hades', first_release_date: 1600000000, genres: ['RPG'], platforms: ['PC'], coverImage: 'co1', summary: 'Fuga', source: 'igdb' },
    { id: 2, name: 'Hades II', first_release_date: null, genres: [], platforms: [], coverImage: null, summary: '', source: 'igdb' },
  ]);
  // Aspas do texto pesquisado são escapadas na consulta da IGDB.
  assertEquals(calls[1].body.includes('search "Ha\\"des"'), true);
  await igdb.search!(params);
  assertEquals(calls.filter((call) => call.url.includes('twitch')).length, 1);
});

Deno.test('429 vira limite (com o Retry-After); outros erros, fonte indisponível', async () => {
  const limited = createIgdbProvider({ env, fetch: fakeIgdb(() => new Response('', { status: 429, headers: { 'Retry-After': '7' } })).doFetch });
  const error = await assertRejects(() => limited.search!(params), ProviderError);
  assertEquals([error.kind, error.retryAfter], ['limit', 7]);
  const broken = createIgdbProvider({ env, fetch: fakeIgdb(() => new Response('', { status: 500 })).doFetch });
  assertEquals((await assertRejects(() => broken.search!(params), ProviderError)).kind, 'unavailable');
});

Deno.test('token recusado (401): a próxima consulta pede outro', async () => {
  let refuse = true;
  const { calls, doFetch } = fakeIgdb(() => {
    if (refuse) {
      refuse = false;
      return new Response('', { status: 401 });
    }
    return jsonResponse([]);
  });
  const igdb = createIgdbProvider({ env, fetch: doFetch });
  await assertRejects(() => igdb.search!(params), ProviderError);
  await igdb.search!(params);
  assertEquals(calls.filter((call) => call.url.includes('twitch')).length, 2);
});

Deno.test('capas por id e filtros guardados fora da instância', async () => {
  const { calls, doFetch } = fakeIgdb((endpoint) => jsonResponse(endpoint === 'games' ? [{ id: 5, cover: { image_id: 'co5' } }, { id: 6 }] : []));
  const stored = { platforms: [{ id: 6, name: 'PC (Microsoft Windows)' }], genres: [], themes: [] };
  const igdb = createIgdbProvider({ env, fetch: doFetch, filterStore: { get: async () => stored, put: async () => {} } });
  assertEquals(await igdb.coversById!([5, 6]), { '5': 'co5' });
  assertEquals(await igdb.filters!(), stored);
  // A plataforma pelo nome usa a lista guardada, sem pedir os filtros à IGDB.
  await igdb.search!({ ...params, platform: 'platform-name:PC%20(Microsoft%20Windows)' });
  assertEquals(calls.at(-1)!.body.includes('platforms = 6'), true);
  assertEquals(calls.some((call) => call.url.endsWith('/platforms')), false);
});

Deno.test('sem as chaves da Twitch, a fonte não está configurada', () => {
  assertEquals(createIgdbProvider({ env: () => undefined }).configured(), false);
  assertEquals(createIgdbProvider({ env }).configured(), true);
});
