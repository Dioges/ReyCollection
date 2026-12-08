// Testes do adaptador do TheGamesDB com um fetch falso: nada vai à API de verdade.
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { createTgdbProvider, matchPlatform } from './tgdb.ts';
import { ProviderError } from './types.ts';

const env = (name: string) => ({ TGDB_API_KEY: 'chave' } as Record<string, string>)[name];
const jsonResponse = (data: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(data), init);
const params = { query: 'Sonic', platform: '', genre: '', versions: false, limit: 12 };

const PLATFORMS = {
  data: {
    platforms: {
      '18': { id: 18, name: 'Sega Genesis', alias: 'sega-genesis' },
      '11': { id: 11, name: 'Sony Playstation 2', alias: 'sony-playstation-2' },
      '10': { id: 10, name: 'Sony Playstation', alias: 'sony-playstation' },
      '4919': { id: 4919, name: 'Sony Playstation 5', alias: 'sony-playstation-5' },
    },
  },
};

const SEARCH = {
  data: {
    count: 2,
    games: [
      { id: 53, game_title: 'Sonic the Hedgehog', release_date: '1991-06-23', platform: 18, overview: 'Corre' },
      { id: 432, game_title: 'Sonic the Hedgehog 2', release_date: null, platform: 18 },
    ],
  },
  include: {
    boxart: {
      base_url: { original: 'https://cdn.thegamesdb.net/images/original/', thumb: 'https://cdn.thegamesdb.net/images/thumb/' },
      data: {
        '53': [
          { type: 'boxart', side: 'back', filename: 'boxart/back/53-1.jpg' },
          { type: 'boxart', side: 'front', filename: 'boxart/front/53-1.jpg' },
        ],
      },
    },
    platform: { data: { '18': { id: 18, name: 'Sega Genesis' } } },
  },
};

// fetch falso que registra os endereços pedidos e responde com reply(url).
function fakeTgdb(reply: (url: URL) => Response) {
  const calls: URL[] = [];
  const doFetch = (async (input: URL) => {
    const url = new URL(input);
    calls.push(url);
    return reply(url);
  }) as unknown as typeof fetch;
  return { calls, doFetch };
}

Deno.test('pesquisa: formato comum, capa da frente da caixa (tamanho thumb) e a chave no parâmetro apikey', async () => {
  const { calls, doFetch } = fakeTgdb(() => jsonResponse(SEARCH));
  const tgdb = createTgdbProvider({ env, fetch: doFetch });
  assertEquals(tgdb.configured(), true);
  assertEquals(await tgdb.search!(params), [
    {
      id: 53, name: 'Sonic the Hedgehog', first_release_date: 677635200, genres: [], platforms: ['Sega Genesis'],
      coverImage: null, coverUrl: 'https://cdn.thegamesdb.net/images/thumb/boxart/front/53-1.jpg', summary: 'Corre', source: 'tgdb',
    },
    {
      id: 432, name: 'Sonic the Hedgehog 2', first_release_date: null, genres: [], platforms: ['Sega Genesis'],
      coverImage: null, coverUrl: null, summary: '', source: 'tgdb',
    },
  ]);
  assertEquals(calls[0].pathname, '/v1.1/Games/ByGameName');
  assertEquals(calls[0].searchParams.get('apikey'), 'chave');
  assertEquals(calls[0].searchParams.get('name'), 'Sonic');
  assertEquals(calls[0].searchParams.get('include'), 'boxart,platform');
  assertEquals(calls[0].searchParams.has('filter[platform]'), false);
});

Deno.test('sem a chave, a fonte fica de fora', () => {
  assertEquals(createTgdbProvider({ env: () => undefined }).configured(), false);
});

Deno.test('filtro de plataforma pelo nome: busca a lista uma vez e guarda no platformStore', async () => {
  const { calls, doFetch } = fakeTgdb((url) => jsonResponse(url.pathname === '/v1/Platforms' ? PLATFORMS : SEARCH));
  let stored: unknown = null;
  const tgdb = createTgdbProvider({ env, fetch: doFetch, platformStore: { get: async () => null, put: async (list) => void (stored = list) } });
  await tgdb.search!({ ...params, platform: `platform-name:${encodeURIComponent('Mega Drive/Genesis')}` });
  await tgdb.search!({ ...params, platform: 'platform-name:PlayStation%202' });
  assertEquals(calls.map((url) => url.pathname), ['/v1/Platforms', '/v1.1/Games/ByGameName', '/v1.1/Games/ByGameName']);
  assertEquals(calls[1].searchParams.get('filter[platform]'), '18');
  assertEquals(calls[2].searchParams.get('filter[platform]'), '11');
  assertEquals((stored as unknown[]).length, 4);
});

Deno.test('plataforma que não dá para traduzir (id da IGDB ou nome desconhecido): nenhum resultado, sem consultar', async () => {
  const { calls, doFetch } = fakeTgdb(() => jsonResponse(PLATFORMS));
  const tgdb = createTgdbProvider({ env, fetch: doFetch });
  assertEquals(await tgdb.search!({ ...params, platform: '48' }), []);
  assertEquals(await tgdb.search!({ ...params, platform: 'platform-name:Atari%20Jaguar' }), []);
  assertEquals(calls.map((url) => url.pathname), ['/v1/Platforms']);
});

Deno.test('matchPlatform: nome igual, marca na frente e partes de nome com barra; ambíguo não vale', () => {
  const list = Object.values(PLATFORMS.data.platforms);
  assertEquals(matchPlatform('PlayStation', list)?.id, 10);
  assertEquals(matchPlatform('PlayStation 5', list)?.id, 4919);
  assertEquals(matchPlatform('Mega Drive/Genesis', list)?.id, 18);
  assertEquals(matchPlatform('Station', list), null);
  assertEquals(matchPlatform('', list), null);
});

Deno.test('403 vira limite por uma hora; outros erros e falha de rede, fonte indisponível', async () => {
  const forbidden = createTgdbProvider({ env, fetch: fakeTgdb(() => new Response('', { status: 403 })).doFetch });
  const limit = await assertRejects(() => forbidden.search!(params), ProviderError);
  assertEquals([limit.kind, limit.retryAfter], ['limit', 3600]);

  const broken = createTgdbProvider({ env, fetch: fakeTgdb(() => new Response('', { status: 500 })).doFetch });
  assertEquals((await assertRejects(() => broken.search!(params), ProviderError)).kind, 'unavailable');

  const offline = createTgdbProvider({ env, fetch: (() => Promise.reject(new TypeError('rede'))) as unknown as typeof fetch });
  assertEquals((await assertRejects(() => offline.search!(params), ProviderError)).kind, 'unavailable');
});

Deno.test('respeita o limite de resultados e um secret TGDB_DAILY_CAP válido', async () => {
  const tgdb = createTgdbProvider({ env, fetch: fakeTgdb(() => jsonResponse(SEARCH)).doFetch });
  assertEquals((await tgdb.search!({ ...params, limit: 1 })).length, 1);
  assertEquals(tgdb.dailyCap, 30);
  const custom = createTgdbProvider({ env: (name) => ({ TGDB_API_KEY: 'k', TGDB_DAILY_CAP: '80' } as Record<string, string>)[name] });
  assertEquals(custom.dailyCap, 80);
});
