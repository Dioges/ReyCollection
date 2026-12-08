// Testes do disjuntor no banco (health.ts) com um fetch falso.
import { assertEquals } from 'jsr:@std/assert@1';
import { createHealth } from './health.ts';

function fakeFetch(respond: () => Response) {
  const calls: { url: string; body: unknown }[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

const silent = () => {};

Deno.test('acquire e report chamam as funções do banco com o nome da fonte', async () => {
  const { calls, doFetch } = fakeFetch(() => new Response('"blocked"'));
  const health = createHealth({ url: 'https://x.supabase.co', key: 'k', fetch: doFetch });
  assertEquals(await health.acquire('igdb', null), 'blocked');
  await health.report('igdb', false, 30);
  assertEquals(calls, [
    { url: 'https://x.supabase.co/rest/v1/rpc/provider_acquire', body: { provider_name: 'igdb', daily_cap: null } },
    { url: 'https://x.supabase.co/rest/v1/rpc/provider_report', body: { provider_name: 'igdb', ok: false, block_seconds: 30 } },
  ]);
});

Deno.test('banco com erro, fora do ar ou sem chave: a fonte é liberada', async () => {
  const failing = createHealth({ url: 'https://x.supabase.co', key: 'k', fetch: fakeFetch(() => new Response('erro', { status: 500 })).doFetch, log: silent });
  assertEquals(await failing.acquire('igdb', null), 'ok');
  const offline = createHealth({ url: 'https://x.supabase.co', key: 'k', fetch: fakeFetch(() => { throw new TypeError('offline'); }).doFetch, log: silent });
  assertEquals(await offline.acquire('igdb', null), 'ok');
  await offline.report('igdb', false);
  const { calls, doFetch } = fakeFetch(() => new Response('"quota"'));
  const noKey = createHealth({ url: 'https://x.supabase.co', key: null, fetch: doFetch });
  assertEquals(await noKey.acquire('igdb', 10), 'ok');
  assertEquals(calls.length, 0);
});
