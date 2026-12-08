// Adaptador do TheGamesDB (api.thegamesdb.net). Fonte reserva: pesquisa jogos pelo nome e traz a capa da caixa
// (boxart da frente), quando a IGDB está fora do ar, bloqueada ou não tem capa para o jogo.
//
// A chave fica só no secret TGDB_API_KEY da função (nunca no app nem no repositório) e vai no parâmetro apikey.
// A API dá uma cota mensal por chave; as imagens (cdn.thegamesdb.net) não contam nela.
import { normalizeQuery } from '../cache.ts';
import { type GameResult, type Provider, ProviderError, type SearchParams } from './types.ts';

type Env = (name: string) => string | undefined;
type Platform = { id: number; name: string; alias?: string };
type PlatformStore = { get(): Promise<Platform[] | null>; put(platforms: Platform[]): Promise<void> };

const API = 'https://api.thegamesdb.net';
// Consultas por dia, se o secret TGDB_DAILY_CAP não disser outro número: reparte a cota do mês e sobra margem.
const DEFAULT_DAILY_CAP = 30;

// Palavras de um nome, sem acentos nem pontuação: "Sony Playstation 2" → ["sony", "playstation", "2"].
const words = (name: string) => normalizeQuery(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const endsWith = (name: string[], part: string[]) => part.length <= name.length && part.every((word, i) => name[name.length - part.length + i] === word);

// Acha a plataforma do TheGamesDB com o nome da coleção ou da IGDB. Aceita o nome igual ou com a marca na
// frente ("PlayStation 2" = "Sony Playstation 2"), sempre com palavras inteiras ("Station" não é "Playstation"),
// e cada parte de um nome com barra ("Mega Drive/Genesis" = "Sega Genesis"). Sem uma plataforma clara, devolve null.
export function matchPlatform(name: string, platforms: Platform[]): Platform | null {
  const wanted = name.split('/').map(words).filter((part) => part.length);
  const same = (a: string[], b: string[]) => a.join(' ') === b.join(' ');
  for (const part of wanted) {
    const exact = platforms.find((p) => same(words(p.name), part));
    if (exact) return exact;
  }
  for (const part of wanted) {
    const suffix = platforms.filter((p) => endsWith(words(p.name), part));
    if (suffix.length === 1) return suffix[0];
  }
  return null;
}

// "1991-06-23" → segundos desde 1970 (o formato de first_release_date da IGDB).
function releaseDate(value: unknown) {
  const time = Date.parse(`${String(value ?? '')}T00:00:00Z`);
  return Number.isFinite(time) ? Math.floor(time / 1000) : null;
}

export function createTgdbProvider(options: { env: Env; fetch?: typeof fetch; platformStore?: PlatformStore }): Provider {
  const { env, fetch: doFetch = fetch, platformStore } = options;
  let cachedPlatforms: Platform[] | null = null;
  const apiKey = () => env('TGDB_API_KEY') || '';
  const cap = Number(env('TGDB_DAILY_CAP'));

  async function get(path: string, query: Record<string, string>) {
    const url = new URL(path, API);
    url.search = new URLSearchParams({ apikey: apiKey(), ...query }).toString();
    let response: Response;
    try {
      response = await doFetch(url);
    } catch {
      throw new ProviderError('O TheGamesDB não respondeu. Tente novamente.', 'unavailable');
    }
    // 403: chave recusada ou cota do mês esgotada. O disjuntor desliga a fonte por uma hora e depois testa de
    // novo com uma consulta só, até a cota renovar (ou a chave ser corrigida).
    if (response.status === 403) throw new ProviderError('O TheGamesDB recusou a consulta (chave ou cota).', 'limit', 3600);
    if (!response.ok) throw new ProviderError('O TheGamesDB não conseguiu concluir a pesquisa. Tente novamente.', 'unavailable');
    return response.json();
  }

  // Lista de plataformas do TheGamesDB (para filtrar pelo nome). Gasta uma consulta; fica guardada no cache.
  async function platforms(): Promise<Platform[]> {
    if (cachedPlatforms) return cachedPlatforms;
    const stored = await platformStore?.get();
    if (stored?.length) return (cachedPlatforms = stored);
    const data = await get('/v1/Platforms', {});
    const list = Object.values(data?.data?.platforms || {}) as Platform[];
    cachedPlatforms = list.map(({ id, name, alias }) => ({ id: Number(id), name: String(name), alias: alias ? String(alias) : undefined }));
    if (cachedPlatforms.length) await platformStore?.put(cachedPlatforms);
    return cachedPlatforms;
  }

  // Filtro de plataforma: só pelo nome (platform-name:...). Um id da IGDB não existe aqui: devolve undefined,
  // e a pesquisa responde vazio em vez de trazer jogos de qualquer plataforma.
  async function platformFilter(value: string): Promise<string | null | undefined> {
    if (!value) return null;
    if (!value.startsWith('platform-name:')) return undefined;
    const match = matchPlatform(decodeURIComponent(value.slice('platform-name:'.length)), await platforms());
    return match ? String(match.id) : undefined;
  }

  async function search(params: SearchParams): Promise<GameResult[]> {
    // O TheGamesDB não filtra por gênero: o filtro é ignorado e a pesquisa vale para todos.
    const platform = await platformFilter(params.platform);
    if (platform === undefined) return [];
    const data = await get('/v1.1/Games/ByGameName', {
      name: params.query,
      fields: 'overview',
      include: 'boxart,platform',
      ...(platform ? { 'filter[platform]': platform } : {}),
    });
    const games = Array.isArray(data?.data?.games) ? data.data.games : [];
    const boxart = data?.include?.boxart || {};
    // thumb: 300 px de largura e ~30 KB, perto da capa da IGDB que o cartão usa (264 px). O "medium" e o
    // "large" são bem maiores (720 e 1.080 px), e o "original" varia de imagem para imagem.
    const base = String(boxart.base_url?.thumb || boxart.base_url?.original || '');
    const platformNames = data?.include?.platform?.data || data?.include?.platform || {};
    const results: GameResult[] = games.slice(0, params.limit).map((game: Record<string, unknown>) => {
      const images = (boxart.data?.[String(game.id)] || []) as { type?: string; side?: string; filename?: string }[];
      const front = images.find((image) => image.type === 'boxart' && image.side === 'front' && image.filename);
      const url = front && base.startsWith('https://') ? `${base}${front.filename}` : null;
      const platformName = platformNames[String(game.platform)]?.name;
      return {
        id: Number(game.id),
        name: String(game.game_title || ''),
        first_release_date: releaseDate(game.release_date),
        genres: [],
        platforms: platformName ? [String(platformName)] : [],
        coverImage: null,
        coverUrl: url,
        summary: String(game.overview || '').slice(0, 1000),
        source: 'tgdb',
      };
    }).filter((game: GameResult) => Number.isInteger(game.id) && game.id > 0 && game.name);
    return results;
  }

  return {
    name: 'tgdb',
    dailyCap: Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_DAILY_CAP,
    configured: () => Boolean(apiKey()),
    search,
  };
}
