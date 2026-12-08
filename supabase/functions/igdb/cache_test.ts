// Testes do cache da função (deno test supabase/functions/igdb). Usam um fetch falso: nada vai à rede.
import { assertEquals } from 'jsr:@std/assert@1';
import { authHeaders, coverKey, createCache, normalizeQuery, searchKey, secretKey } from './cache.ts';

type Call = { url: string; body: unknown; headers: Record<string, string> };

// fetch falso: registra as chamadas e responde com o que o teste mandar.
function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const call = { url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> };
    calls.push(call);
    return respond(call);
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const silent = () => {};

Deno.test('a mesma pesquisa, com outros espaços e maiúsculas, usa a mesma chave', () => {
  assertEquals(normalizeQuery('  Zelda   Breath '), 'zelda breath');
  const params = { platform: '', genre: '', versions: false, limit: 12 };
  assertEquals(searchKey('igdb', { query: 'Zelda  BREATH', ...params }), searchKey('igdb', { query: 'zelda breath', ...params }));
  assertEquals(searchKey('igdb', { query: 'zelda', ...params }) === searchKey('igdb', { query: 'zelda', ...params, limit: 30 }), false);
  assertEquals(coverKey('igdb', 1942), 'igdb:cover:1942');
});

Deno.test('a chave secreta nova tem preferência sobre a antiga', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  assertEquals(secretKey(env({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', SUPABASE_SERVICE_ROLE_KEY: 'eyJold' })), 'sb_secret_x');
  assertEquals(secretKey(env({ SUPABASE_SECRET_KEYS: 'inválido', SUPABASE_SERVICE_ROLE_KEY: 'eyJold' })), 'eyJold');
  assertEquals(secretKey(env({})), null);
});

Deno.test('chave antiga (JWT) também vai no Authorization; a nova, só no apikey', () => {
  assertEquals(authHeaders('eyJabc').Authorization, 'Bearer eyJabc');
  assertEquals(authHeaders('sb_secret_x').Authorization, undefined);
  assertEquals(authHeaders('sb_secret_x').apikey, 'sb_secret_x');
});

Deno.test('sem endereço ou chave, o cache fica desligado e não chama a rede', async () => {
  const { calls, doFetch } = fakeFetch(() => new Response('[]'));
  const cache = createCache({ url: 'https://x.supabase.co', key: null, fetch: doFetch });
  assertEquals((await cache.get(['a'])).size, 0);
  await cache.put([{ key: 'a', payload: 1, ttl: 60 }]);
  assertEquals(calls.length, 0);
});

Deno.test('get lê várias chaves numa só chamada e put grava as entradas', async () => {
  const { calls, doFetch } = fakeFetch((call) => new Response(call.url.endsWith('search_cache_get')
    ? JSON.stringify([{ key: 'igdb:cover:1', payload: { image: 'abc' } }])
    : ''));
  const cache = createCache({ url: 'https://x.supabase.co', key: 'sb_secret_x', fetch: doFetch });
  const found = await cache.get(['igdb:cover:1', 'igdb:cover:2']);
  assertEquals([...found], [['igdb:cover:1', { image: 'abc' }]]);
  assertEquals(calls[0].url, 'https://x.supabase.co/rest/v1/rpc/search_cache_get');
  assertEquals(calls[0].body, { keys: ['igdb:cover:1', 'igdb:cover:2'] });

  await cache.put([{ key: 'igdb:cover:2', payload: { image: null }, ttl: 60 }]);
  assertEquals(calls[1].url, 'https://x.supabase.co/rest/v1/rpc/search_cache_put');
  assertEquals(calls[1].body, { entries: [{ key: 'igdb:cover:2', payload: { image: null }, ttl: 60 }] });

  // Nada para ler ou gravar: nenhuma chamada a mais.
  await cache.get([]);
  await cache.put([]);
  assertEquals(calls.length, 2);
});

Deno.test('banco com erro ou fora do ar: o cache responde vazio e não interrompe a pesquisa', async () => {
  const logged: unknown[] = [];
  const log = (...args: unknown[]) => logged.push(args[0]);
  const failing = createCache({ url: 'https://x.supabase.co', key: 'k', fetch: fakeFetch(() => new Response('erro', { status: 500 })).doFetch, log });
  assertEquals((await failing.get(['a'])).size, 0);
  await failing.put([{ key: 'a', payload: 1, ttl: 60 }]);
  const offline = createCache({ url: 'https://x.supabase.co', key: 'k', fetch: fakeFetch(() => { throw new TypeError('offline'); }).doFetch, log: silent });
  assertEquals((await offline.get(['a'])).size, 0);
  await offline.put([{ key: 'a', payload: 1, ttl: 60 }]);
  assertEquals(logged, ['search_cache_get', 'search_cache_put']);
});
