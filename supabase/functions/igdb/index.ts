// Edge Function de pesquisa de jogos. Recebe as ações do app (filters, search, covers), responde pelo cache
// quando pode e, senão, consulta as fontes de jogos em ordem (orchestrator.ts), com a cota de cada usuário.
// As fontes ficam em providers/: a IGDB (principal), o TheGamesDB (reserva, com capas de caixa) e a SteamGridDB
// (só mais opções de capa, quando a pessoa pede: ação coverOptions).
import { withSupabase } from 'npm:@supabase/server@1';
import { coverKey, createCache, filtersKey, normalizeQuery, searchKey, secretKey, TTL } from './cache.ts';
import { createHealth } from './health.ts';
import { NoProviderError, searchIsEmpty, withFallback } from './orchestrator.ts';
import { createIgdbProvider, MAX_COVER_IDS } from './providers/igdb.ts';
import { createSgdbProvider } from './providers/sgdb.ts';
import { createTgdbProvider } from './providers/tgdb.ts';
import type { Filters, GameResult } from './providers/types.ts';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

const env = (name: string) => Deno.env.get(name);
const database = { url: env('SUPABASE_URL'), key: secretKey(env) };

// Cache no banco (cache.ts), compartilhado por todos: o que ele responde não gasta a cota das fontes nem a do usuário.
const cache = createCache(database);
// Disjuntor e cota diária de cada fonte (health.ts).
const health = createHealth(database);

// Fontes em ordem de preferência: a primeira que responder fica com a consulta.
const providers = [
  createIgdbProvider({
    env,
    filterStore: {
      get: async () => ((await cache.get([filtersKey('igdb')])).get(filtersKey('igdb')) as Filters | undefined) ?? null,
      put: (filters) => cache.put([{ key: filtersKey('igdb'), payload: filters, ttl: TTL.filters }]),
    },
  }),
  // Sem o secret TGDB_API_KEY, fica de fora (configured() responde false).
  createTgdbProvider({
    env,
    platformStore: {
      get: async () => ((await cache.get([filtersKey('tgdb')])).get(filtersKey('tgdb')) as { id: number; name: string }[] | undefined) ?? null,
      put: (platforms) => cache.put([{ key: filtersKey('tgdb'), payload: platforms, ttl: TTL.filters }]),
    },
  }),
  // Sem o secret STEAMGRIDDB_API_KEY, fica de fora. Só tem coverOptions: nunca entra na pesquisa nem no lote.
  createSgdbProvider({ env }),
];

// Conta uma pesquisa na cota do usuário (função igdb_consume_search em supabase/schema.sql).
// Usa o token de quem chamou, então o banco sabe de quem é a cota (auth.uid()).
async function consumeSearchQuota(request: Request) {
  const apikey = request.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '';
  const response = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/igdb_consume_search`, {
    method: 'POST',
    headers: { apikey, Authorization: request.headers.get('Authorization') || '', 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) {
    console.error('igdb_consume_search', response.status, await response.text());
    throw new Error('Não foi possível verificar o limite de pesquisas. Tente novamente.');
  }
  return (await response.json()) === true;
}

// Qual limite foi atingido ('minute' ou 'day') e quando volta, pela função igdb_search_limit do schema.sql.
// Se ela ainda não existir no banco (schema.sql antigo), devolve null e a resposta fica sem esses detalhes.
async function searchLimit(request: Request): Promise<{ limit: string; reset_at: string } | null> {
  try {
    const response = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/igdb_search_limit`, {
      method: 'POST',
      headers: {
        apikey: request.headers.get('apikey') || env('SUPABASE_ANON_KEY') || '',
        Authorization: request.headers.get('Authorization') || '',
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data && (data.limit === 'day' || data.limit === 'minute') ? data : null;
  } catch {
    return null;
  }
}

async function quotaExceeded(request: Request, generic = false) {
  const detail = await searchLimit(request);
  const error = generic
    ? 'Limite de pesquisas atingido. Tente novamente mais tarde.'
    : detail?.limit === 'day'
    ? 'Limite de 2.000 pesquisas por dia atingido. Tente novamente amanhã.'
    : detail?.limit === 'minute'
    ? 'Limite de 20 pesquisas por minuto atingido. Aguarde um minuto e tente novamente.'
    : 'Limite de pesquisas atingido (20 por minuto e 2.000 por dia). Tente novamente mais tarde.';
  return json({ error, limit: detail?.limit, resetAt: detail?.reset_at }, 429);
}

Deno.serve(withSupabase({ auth: 'user' }, async (request) => {
  if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  try {
    const body = await request.json();

    if (body.action === 'filters') {
      const { result } = await withFallback(providers, health, (provider) => provider.filters!(), { supports: (p) => Boolean(p.filters) });
      return json(result);
    }

    if (body.action === 'search') {
      const query = String(body.q || '').trim().slice(0, 100);
      if (query.length < 2) return json({ error: 'Digite pelo menos 2 caracteres para pesquisar.' }, 400);
      const params = {
        query,
        platform: String(body.platform || ''),
        genre: String(body.genre || ''),
        versions: body.versions === true,
        // Quantos resultados (a escolha de capa pede mais, de todas as plataformas): de 1 a 50, 12 por padrão.
        limit: Math.min(50, Math.max(1, Math.trunc(Number(body.limit)) || 12)),
      };
      // covers: a pesquisa é para achar capas. Se a primeira fonte responder só jogos sem capa, tenta a próxima.
      const covers = body.covers === true;
      const key = searchKey(covers ? 'covers' : 'igdb', params);
      const cached = (await cache.get([key])).get(key);
      if (Array.isArray(cached)) return json({ games: cached, cached: true });
      if (!await consumeSearchQuota(request)) return quotaExceeded(request);
      const { result: games } = await withFallback<GameResult[]>(providers, health, (provider) => provider.search!(params), {
        supports: (p) => Boolean(p.search),
        isEmpty: searchIsEmpty(covers),
      });
      await cache.put([{ key, payload: games, ttl: TTL.search }]);
      return json({ games });
    }

    // Mais opções de capa para um nome (SteamGridDB). Só pelo botão "Mais opções" do formulário: os termos da
    // SteamGridDB não permitem uso automatizado, por isso a busca em lote nunca chama esta ação.
    if (body.action === 'coverOptions') {
      const query = String(body.q || '').trim().slice(0, 100);
      if (query.length < 2) return json({ error: 'Digite pelo menos 2 caracteres para pesquisar.' }, 400);
      if (!providers.some((p) => p.coverOptions && p.configured())) {
        return json({ error: 'As opções extras de capa não estão configuradas (secret STEAMGRIDDB_API_KEY).' }, 503);
      }
      const key = `sgdb:options:${normalizeQuery(query)}`;
      const cached = (await cache.get([key])).get(key);
      if (Array.isArray(cached)) return json({ games: cached, cached: true });
      if (!await consumeSearchQuota(request)) return quotaExceeded(request);
      const { result: games } = await withFallback(providers, health, (provider) => provider.coverOptions!(query), {
        supports: (p) => Boolean(p.coverOptions),
      });
      await cache.put([{ key, payload: games, ttl: TTL.search }]);
      return json({ games });
    }

    if (body.action === 'covers') {
      const ids = [...new Set<number>((Array.isArray(body.ids) ? body.ids : []).map(Number))]
        .filter((id) => Number.isInteger(id) && id > 0);
      if (!ids.length || ids.length > MAX_COVER_IDS) return json({ error: `Informe de 1 a ${MAX_COVER_IDS} ids de jogos.` }, 400);
      // O cache guarda { image } por jogo, inclusive image null (a IGDB não tem capa), para não perguntar de novo.
      const stored = await cache.get(ids.map((id) => coverKey('igdb', id)));
      const covers: Record<string, string> = {};
      const missing: number[] = [];
      ids.forEach((id) => {
        const entry = stored.get(coverKey('igdb', id)) as { image?: string | null } | undefined;
        if (!entry) missing.push(id);
        else if (entry.image) covers[id] = entry.image;
      });
      if (!missing.length) return json({ covers, cached: true });
      // Uma consulta com vários jogos conta como uma pesquisa no limite; só os que faltam no cache vão à fonte.
      if (!await consumeSearchQuota(request)) return quotaExceeded(request, true);
      // Os ids são da IGDB: só ela (ou uma fonte que entenda esses ids) responde.
      const { result: found } = await withFallback(providers, health, (provider) => provider.coversById!(missing), {
        supports: (p) => Boolean(p.coversById),
      });
      await cache.put(missing.map((id) => ({
        key: coverKey('igdb', id),
        payload: { image: found[id] || null },
        ttl: found[id] ? TTL.cover : TTL.noCover,
      })));
      return json({ covers: { ...covers, ...found } });
    }

    return json({ error: 'Ação inválida.' }, 400);
  } catch (error) {
    const message = error instanceof NoProviderError || error instanceof Error ? error.message : 'Não foi possível acessar as fontes de jogos.';
    return json({ error: message }, 502);
  }
}));
