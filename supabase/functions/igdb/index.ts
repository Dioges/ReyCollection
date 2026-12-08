import { withSupabase } from 'npm:@supabase/server@1';
import { coverKey, createCache, filtersKey, searchKey, secretKey, TTL } from './cache.ts';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

let accessToken = '';
let tokenExpiresAt = 0;
let cachedFilters: { platforms: any[]; genres: any[]; themes: any[] } | null = null;
let filtersExpiresAt = 0;

// Cache no banco (cache.ts), compartilhado por todos: o que ele responde não gasta a cota da IGDB nem a do usuário.
const cache = createCache({ url: Deno.env.get('SUPABASE_URL'), key: secretKey((name) => Deno.env.get(name)) });

// Conta uma pesquisa na cota do usuário (função igdb_consume_search em supabase/schema.sql).
// Usa o token de quem chamou, então o banco sabe de quem é a cota (auth.uid()).
async function consumeSearchQuota(request: Request) {
  const url = Deno.env.get('SUPABASE_URL');
  const apikey = request.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '';
  const response = await fetch(`${url}/rest/v1/rpc/igdb_consume_search`, {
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
    const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/igdb_search_limit`, {
      method: 'POST',
      headers: {
        apikey: request.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || '',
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

async function getAccessToken() {
  if (accessToken && Date.now() < tokenExpiresAt) return accessToken;
  const clientId = Deno.env.get('TWITCH_CLIENT_ID');
  const clientSecret = Deno.env.get('TWITCH_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Configure os secrets TWITCH_CLIENT_ID e TWITCH_CLIENT_SECRET no Supabase.');
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' });
  const response = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  if (!response.ok) throw new Error('A autenticação da IGDB falhou. Confira as credenciais da Twitch.');
  const token = await response.json();
  accessToken = token.access_token;
  tokenExpiresAt = Date.now() + Math.max(0, Number(token.expires_in || 0) - 120) * 1000;
  return accessToken;
}

async function igdbPost(endpoint: string, body: string) {
  const clientId = Deno.env.get('TWITCH_CLIENT_ID');
  const token = await getAccessToken();
  const response = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
    method: 'POST',
    headers: { 'Client-ID': clientId!, 'Authorization': `Bearer ${token}`, 'Accept': 'application/json', 'Content-Type': 'text/plain' },
    body,
  });
  if (response.status === 429) throw new Error('A IGDB limitou as pesquisas por alguns instantes. Tente novamente em breve.');
  if (!response.ok) throw new Error('A IGDB não conseguiu concluir a pesquisa. Tente novamente.');
  return response.json();
}

async function getFilterOptions() {
  if (cachedFilters && Date.now() < filtersExpiresAt) return cachedFilters;
  const stored = (await cache.get([filtersKey('igdb')])).get(filtersKey('igdb')) as typeof cachedFilters | undefined;
  if (stored?.platforms?.length) {
    cachedFilters = stored;
    filtersExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
    return cachedFilters;
  }
  const [platforms, genres, themes] = await Promise.all([
    igdbPost('platforms', 'fields id, name, generation, platform_type.name; sort name asc; limit 500;'),
    igdbPost('genres', 'fields id, name; sort name asc; limit 500;'),
    igdbPost('themes', 'fields id, name; sort name asc; limit 500;'),
  ]);
  cachedFilters = {
    platforms: platforms.map(({ id, name, generation, platform_type }: any) => ({ id, name, generation, platformType: platform_type?.name || '' })).filter((item: any) => item.name),
    genres: genres.map(({ id, name }: any) => ({ id, name })).filter((item: any) => item.name),
    themes: themes.map(({ id, name }: any) => ({ id, name })).filter((item: any) => item.name),
  };
  filtersExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
  await cache.put([{ key: filtersKey('igdb'), payload: cachedFilters, ttl: TTL.filters }]);
  return cachedFilters;
}

// versions: inclui edições e remasters que a IGDB cadastra como versão de outro jogo (version_parent), usado
// na busca de capas; a pesquisa para cadastrar um jogo mostra só os jogos principais.
async function searchGames(query: string, platformId = '', genreId = '', versions = false, limit = 12) {
  const escapedCharacters: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\r': ' ', '\n': ' ' };
  const safeQuery = query.replace(/[\\"\r\n]/g, (character) => escapedCharacters[character]);
  const constraints = versions ? [] : ['version_parent = null'];
  let resolvedPlatformId = /^\d+$/.test(platformId) ? platformId : '';
  const genreIdMatch = genreId.match(/^(genre|theme):(\d+)$/);
  let resolvedGenre: [string, string] | null = genreIdMatch ? [genreIdMatch[1], genreIdMatch[2]] : null;
  const platformName = platformId.startsWith('platform-name:') ? decodeURIComponent(platformId.slice('platform-name:'.length)) : '';
  const genreName = genreId.match(/^(genre|theme)-name:(.+)$/);
  if (platformName || genreName) await getFilterOptions();
  if (platformName) {
    const match = cachedFilters!.platforms.find((item) => item.name.toLocaleLowerCase('pt-BR') === platformName.toLocaleLowerCase('pt-BR'));
    if (match) resolvedPlatformId = String(match.id);
  }
  if (genreName) {
    const kind = genreName[1];
    const name = decodeURIComponent(genreName[2]);
    const match = (kind === 'genre' ? cachedFilters!.genres : cachedFilters!.themes).find((item) => item.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'));
    if (match) resolvedGenre = [kind, String(match.id)];
  }
  if (resolvedPlatformId) constraints.push(`platforms = ${resolvedPlatformId}`);
  if (resolvedGenre?.[1]) constraints.push(`${resolvedGenre[0]}s = ${resolvedGenre[1]}`);
  const where = constraints.length ? ` where ${constraints.join(' & ')};` : '';
  const body = `fields name, first_release_date, genres.name, platforms.name, cover.image_id, summary; search "${safeQuery}";${where} limit ${limit};`;
  const games = await igdbPost('games', body);
  return games.map((game: any) => ({
    id: game.id,
    name: game.name,
    first_release_date: game.first_release_date || null,
    genres: (game.genres || []).map((genre: any) => genre.name).filter(Boolean),
    platforms: (game.platforms || []).map((platform: any) => platform.name).filter(Boolean),
    coverImage: game.cover?.image_id || null,
    summary: game.summary || '',
  }));
}

// Capas de vários jogos pelo id da IGDB (jogos já vinculados), numa só consulta: { covers: { id: image_id } }.
const MAX_COVER_IDS = 500;
async function coversById(ids: number[]) {
  const games = await igdbPost('games', `fields cover.image_id; where id = (${ids.join(',')}); limit ${MAX_COVER_IDS};`);
  const covers: Record<string, string> = {};
  games.forEach((game: any) => {
    if (game.cover?.image_id) covers[game.id] = game.cover.image_id;
  });
  return covers;
}

Deno.serve(withSupabase({ auth: 'user' }, async (request) => {
  if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  try {
    const body = await request.json();
    if (body.action === 'filters') return json(await getFilterOptions());
    if (body.action === 'search') {
      const query = String(body.q || '').trim().slice(0, 100);
      if (query.length < 2) return json({ error: 'Digite pelo menos 2 caracteres para pesquisar.' }, 400);
      const platform = String(body.platform || '');
      const genre = String(body.genre || '');
      const versions = body.versions === true;
      // Quantos resultados (a escolha de capa pede mais, de todas as plataformas): de 1 a 50, 12 por padrão.
      const limit = Math.min(50, Math.max(1, Math.trunc(Number(body.limit)) || 12));
      const key = searchKey('igdb', { query, platform, genre, versions, limit });
      const cached = (await cache.get([key])).get(key);
      if (Array.isArray(cached)) return json({ games: cached, cached: true });
      if (!await consumeSearchQuota(request)) {
        const detail = await searchLimit(request);
        const error = detail?.limit === 'day'
          ? 'Limite de 2.000 pesquisas por dia atingido. Tente novamente amanhã.'
          : detail?.limit === 'minute'
          ? 'Limite de 20 pesquisas por minuto atingido. Aguarde um minuto e tente novamente.'
          : 'Limite de pesquisas atingido (20 por minuto e 2.000 por dia). Tente novamente mais tarde.';
        return json({ error, limit: detail?.limit, resetAt: detail?.reset_at }, 429);
      }
      const games = await searchGames(query, platform, genre, versions, limit);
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
      // Uma consulta com vários jogos conta como uma pesquisa no limite; só os que faltam no cache vão à IGDB.
      if (!await consumeSearchQuota(request)) {
        const detail = await searchLimit(request);
        return json({ error: 'Limite de pesquisas atingido. Tente novamente mais tarde.', limit: detail?.limit, resetAt: detail?.reset_at }, 429);
      }
      const found = await coversById(missing);
      await cache.put(missing.map((id) => ({
        key: coverKey('igdb', id),
        payload: { image: found[id] || null },
        ttl: found[id] ? TTL.cover : TTL.noCover,
      })));
      return json({ covers: { ...covers, ...found } });
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Não foi possível acessar a IGDB.' }, 502);
  }
}));
