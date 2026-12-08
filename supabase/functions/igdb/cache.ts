// Cache persistente das consultas às fontes de jogos, na tabela search_cache (ver supabase/schema.sql).
// Compartilhado por todos os usuários e por todas as instâncias da função: uma pesquisa já feita, ou uma capa
// já encontrada, não volta a gastar a cota da fonte nem a do usuário.
// O cache é só um atalho: se o banco falhar, get() devolve vazio e put() não faz nada, e a consulta segue
// direto para a fonte. Por isso nenhum erro daqui interrompe uma pesquisa.

const DAY = 24 * 60 * 60;

// Validade de cada tipo de entrada, em segundos.
export const TTL = {
  search: 7 * DAY, // resultados de pesquisa: lançamentos novos aparecem em até uma semana
  cover: 30 * DAY, // capa encontrada: quase nunca muda
  noCover: 3 * DAY, // jogo sem capa na fonte: tenta de novo em poucos dias
  filters: 7 * DAY, // listas de plataformas e gêneros
};

export type CacheEntry = { key: string; payload: unknown; ttl: number };
export type Cache = {
  get(keys: string[]): Promise<Map<string, unknown>>;
  put(entries: CacheEntry[]): Promise<void>;
};

// "Zelda  Breath" e "zelda breath" são a mesma pesquisa.
export const normalizeQuery = (query: string) => query.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

export function searchKey(source: string, params: { query: string; platform: string; genre: string; versions: boolean; limit: number }) {
  const { query, platform, genre, versions, limit } = params;
  return `${source}:search:${JSON.stringify([normalizeQuery(query), platform, genre, versions, limit])}`;
}

export const coverKey = (source: string, id: number) => `${source}:cover:${id}`;
export const filtersKey = (source: string) => `${source}:filters`;

// Chave secreta do projeto, que dá à função acesso à tabela sem políticas. Projetos novos recebem
// SUPABASE_SECRET_KEYS (um JSON com a chave "default"); os antigos, SUPABASE_SERVICE_ROLE_KEY.
export function secretKey(env: (name: string) => string | undefined): string | null {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}');
    if (typeof keys.default === 'string' && keys.default) return keys.default;
  } catch {
    // JSON inválido: tenta a chave antiga.
  }
  return env('SUPABASE_SERVICE_ROLE_KEY') || null;
}

// As chaves antigas são JWT (começam com "eyJ") e também vão no Authorization; as novas, só no apikey.
export function authHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

const noCache: Cache = { get: async () => new Map(), put: async () => {} };

export function createCache(options: { url?: string; key: string | null; fetch?: typeof fetch; log?: (...args: unknown[]) => void }): Cache {
  const { url, key, fetch: doFetch = fetch, log = console.error } = options;
  if (!url || !key) return noCache;
  const rpc = (name: string, body: unknown) => doFetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: authHeaders(key), body: JSON.stringify(body),
  });
  return {
    async get(keys) {
      const found = new Map<string, unknown>();
      if (!keys.length) return found;
      try {
        const response = await rpc('search_cache_get', { keys });
        if (!response.ok) {
          log('search_cache_get', response.status, await response.text());
          return found;
        }
        const rows = await response.json();
        if (Array.isArray(rows)) rows.forEach((row) => found.set(row.key, row.payload));
      } catch (error) {
        log('search_cache_get', error);
      }
      return found;
    },
    async put(entries) {
      if (!entries.length) return;
      try {
        const response = await rpc('search_cache_put', { entries });
        if (!response.ok) log('search_cache_put', response.status, await response.text());
      } catch (error) {
        log('search_cache_put', error);
      }
    },
  };
}
