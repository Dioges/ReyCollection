// Testes do adaptador da SteamGridDB com um fetch falso: nada vai à API de verdade.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { createSgdbProvider } from './sgdb.ts';
import { ProviderError } from './types.ts';

const env = (name: string) => ({ STEAMGRIDDB_API_KEY: 'chave' } as Record<string, string>)[name];
const jsonResponse = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(data), init);

const grid = (id: number, author = 'Fulano') => ({
  id, score: 3, style: 'alternate', url: `https://cdn2.steamgriddb.com/grid/${id}.png`,
  thumb: `https://cdn2.steamgriddb.com/thumb/${id}.jpg`, tags: [], author: { name: author, steam64: '1', avatar: '' },
});

// fetch falso: registra cada pedido (endereço e cabeçalhos) e responde com reply(url).
function fakeSgdb(reply: (url: URL) => Response) {
  const calls: { url: URL; auth: string | null }[] = [];
  const doFetch = (async (input: URL, init?: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, auth: new Headers(init?.headers).get('Authorization') });
    return reply(url);
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const ROUTES = (url: URL) => {
  if (url.pathname.startsWith('/api/v2/search/autocomplete/')) {
    return jsonResponse({ success: true, data: [
      { id: 10, name: 'Hades', release_date: 1600300800, types: ['steam'], verified: true },
      { id: 20, name: 'Hades II', types: ['steam'], verified: true },
      { id: 30, name: 'Hadean Lands', types: [], verified: false },
    ] });
  }
  if (url.pathname === '/api/v2/grids/game/10') return jsonResponse({ success: true, data: [grid(1), { ...grid(2), thumb: 'http://inseguro/2.jpg', url: '' }] });
  if (url.pathname === '/api/v2/grids/game/20') return jsonResponse({ success: true, data: [grid(3, 'Beltrana')] });
  return new Response('', { status: 404 });
};

Deno.test('opções de capa: dois primeiros jogos, miniaturas https, autor e a chave no cabeçalho', async () => {
  const { calls, doFetch } = fakeSgdb(ROUTES);
  const sgdb = createSgdbProvider({ env, fetch: doFetch });
  assertEquals(sgdb.configured(), true);
  assertEquals(sgdb.search, undefined); // não entra na pesquisa nem na busca em lote
  const options = await sgdb.coverOptions!('Hades II');
  assertEquals(options.map((o) => [o.id, o.name, o.coverUrl, o.author, o.source]), [
    [10, 'Hades', 'https://cdn2.steamgriddb.com/thumb/1.jpg', 'Fulano', 'sgdb'],
    [20, 'Hades II', 'https://cdn2.steamgriddb.com/thumb/3.jpg', 'Beltrana', 'sgdb'],
  ]);
  assertEquals(options[0].first_release_date, 1600300800);
  assertEquals(options[1].first_release_date, null);
  assertEquals(calls.map((c) => c.url.pathname), ['/api/v2/search/autocomplete/Hades%20II', '/api/v2/grids/game/10', '/api/v2/grids/game/20']);
  assertEquals(calls.every((c) => c.auth === 'Bearer chave'), true);
  // A chave nunca vai no endereço; os filtros pedem capas verticais, estáticas e sem conteúdo marcado.
  const query = calls[1].url.searchParams;
  assertEquals(calls.some((c) => c.url.search.includes('chave')), false);
  assertEquals([query.get('dimensions'), query.get('types'), query.get('nsfw'), query.get('humor'), query.get('epilepsy')],
    ['600x900,342x482,660x930', 'static', 'false', 'false', 'false']);
});

Deno.test('nada encontrado (404 ou success false): lista vazia; sem a chave, a fonte fica de fora', async () => {
  const notFound = createSgdbProvider({ env, fetch: fakeSgdb(() => new Response('', { status: 404 })).doFetch });
  assertEquals(await notFound.coverOptions!('xyz'), []);
  const unsuccessful = createSgdbProvider({ env, fetch: fakeSgdb(() => jsonResponse({ success: false, errors: ['x'] })).doFetch });
  assertEquals(await unsuccessful.coverOptions!('xyz'), []);
  assertEquals(createSgdbProvider({ env: () => undefined }).configured(), false);
});

Deno.test('429 e chave recusada viram limite; outros erros e falha de rede, fonte indisponível', async () => {
  const limited = createSgdbProvider({ env, fetch: fakeSgdb(() => new Response('', { status: 429, headers: { 'Retry-After': '30' } })).doFetch });
  const limit = await assertRejects(() => limited.coverOptions!('Hades'), ProviderError);
  assertEquals([limit.kind, limit.retryAfter], ['limit', 30]);

  const refused = createSgdbProvider({ env, fetch: fakeSgdb(() => new Response('', { status: 401 })).doFetch });
  const key = await assertRejects(() => refused.coverOptions!('Hades'), ProviderError);
  assertEquals([key.kind, key.retryAfter], ['limit', 3600]);

  const broken = createSgdbProvider({ env, fetch: fakeSgdb(() => new Response('', { status: 500 })).doFetch });
  assertEquals((await assertRejects(() => broken.coverOptions!('Hades'), ProviderError)).kind, 'unavailable');

  const offline = createSgdbProvider({ env, fetch: (() => Promise.reject(new TypeError('rede'))) as unknown as typeof fetch });
  assertEquals((await assertRejects(() => offline.coverOptions!('Hades'), ProviderError)).kind, 'unavailable');
});
