// Adaptador da IGDB (api.igdb.com, autenticada pela Twitch). Fonte principal: pesquisa, filtros e capas por id.
import { type Filters, type GameResult, type Provider, ProviderError, type SearchParams } from './types.ts';

type Env = (name: string) => string | undefined;
type FilterStore = { get(): Promise<Filters | null>; put(filters: Filters): Promise<void> };

const MAX_COVER_IDS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

// Segundos pedidos pelo cabeçalho Retry-After; sem ele, um minuto.
function retryAfter(response: Response) {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 60;
}

// filterStore guarda as listas de plataformas e gêneros fora da instância (o cache no banco), para uma
// instância nova não precisar pedir de novo à IGDB.
export function createIgdbProvider(options: { env: Env; fetch?: typeof fetch; filterStore?: FilterStore }): Provider {
  const { env, fetch: doFetch = fetch, filterStore } = options;
  let accessToken = '';
  let tokenExpiresAt = 0;
  let cachedFilters: Filters | null = null;
  let filtersExpiresAt = 0;

  const credentials = () => ({ clientId: env('TWITCH_CLIENT_ID'), clientSecret: env('TWITCH_CLIENT_SECRET') });

  async function getAccessToken() {
    if (accessToken && Date.now() < tokenExpiresAt) return accessToken;
    const { clientId, clientSecret } = credentials();
    const body = new URLSearchParams({ client_id: clientId!, client_secret: clientSecret!, grant_type: 'client_credentials' });
    const response = await doFetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    if (!response.ok) throw new ProviderError('A autenticação da IGDB falhou. Confira as credenciais da Twitch.', 'unavailable');
    const token = await response.json();
    accessToken = token.access_token;
    tokenExpiresAt = Date.now() + Math.max(0, Number(token.expires_in || 0) - 120) * 1000;
    return accessToken;
  }

  async function igdbPost(endpoint: string, body: string) {
    const token = await getAccessToken();
    const response = await doFetch(`https://api.igdb.com/v4/${endpoint}`, {
      method: 'POST',
      headers: { 'Client-ID': credentials().clientId!, 'Authorization': `Bearer ${token}`, 'Accept': 'application/json', 'Content-Type': 'text/plain' },
      body,
    });
    if (response.status === 429) {
      throw new ProviderError('A IGDB limitou as pesquisas por alguns instantes. Tente novamente em breve.', 'limit', retryAfter(response));
    }
    // Token recusado (expirou antes do previsto): o próximo pedido busca outro.
    if (response.status === 401) accessToken = '';
    if (!response.ok) throw new ProviderError('A IGDB não conseguiu concluir a pesquisa. Tente novamente.', 'unavailable');
    return response.json();
  }

  async function filters(): Promise<Filters> {
    if (cachedFilters && Date.now() < filtersExpiresAt) return cachedFilters;
    const stored = await filterStore?.get();
    if (stored?.platforms?.length) {
      cachedFilters = stored;
      filtersExpiresAt = Date.now() + DAY_MS;
      return stored;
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
    filtersExpiresAt = Date.now() + DAY_MS;
    await filterStore?.put(cachedFilters);
    return cachedFilters;
  }

  // versions: inclui edições e remasters que a IGDB cadastra como versão de outro jogo (version_parent), usado
  // na busca de capas; a pesquisa para cadastrar um jogo mostra só os jogos principais.
  async function search({ query, platform, genre, versions, limit }: SearchParams): Promise<GameResult[]> {
    const escapedCharacters: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\r': ' ', '\n': ' ' };
    const safeQuery = query.replace(/[\\"\r\n]/g, (character) => escapedCharacters[character]);
    const constraints = versions ? [] : ['version_parent = null'];
    let resolvedPlatformId = /^\d+$/.test(platform) ? platform : '';
    const genreIdMatch = genre.match(/^(genre|theme):(\d+)$/);
    let resolvedGenre: [string, string] | null = genreIdMatch ? [genreIdMatch[1], genreIdMatch[2]] : null;
    const platformName = platform.startsWith('platform-name:') ? decodeURIComponent(platform.slice('platform-name:'.length)) : '';
    const genreName = genre.match(/^(genre|theme)-name:(.+)$/);
    const lists = platformName || genreName ? await filters() : null;
    const sameName = (a: string, b: string) => a.toLocaleLowerCase('pt-BR') === b.toLocaleLowerCase('pt-BR');
    if (lists && platformName) {
      const match = lists.platforms.find((item) => sameName(item.name, platformName));
      if (match) resolvedPlatformId = String(match.id);
    }
    if (lists && genreName) {
      const kind = genreName[1];
      const name = decodeURIComponent(genreName[2]);
      const match = (kind === 'genre' ? lists.genres : lists.themes).find((item) => sameName(item.name, name));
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
      genres: (game.genres || []).map((item: any) => item.name).filter(Boolean),
      platforms: (game.platforms || []).map((item: any) => item.name).filter(Boolean),
      coverImage: game.cover?.image_id || null,
      summary: game.summary || '',
      source: 'igdb',
    }));
  }

  // Capas de vários jogos pelo id da IGDB, numa só consulta: { [id]: image_id }, só com os que têm capa.
  async function coversById(ids: number[]) {
    const games = await igdbPost('games', `fields cover.image_id; where id = (${ids.join(',')}); limit ${MAX_COVER_IDS};`);
    const covers: Record<string, string> = {};
    games.forEach((game: any) => {
      if (game.cover?.image_id) covers[game.id] = game.cover.image_id;
    });
    return covers;
  }

  return {
    name: 'igdb',
    dailyCap: null, // a IGDB limita por segundo, não por dia
    configured: () => Boolean(credentials().clientId && credentials().clientSecret),
    search,
    coversById,
    filters,
  };
}

export { MAX_COVER_IDS };
