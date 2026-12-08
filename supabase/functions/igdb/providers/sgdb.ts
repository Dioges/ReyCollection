// Adaptador da SteamGridDB (www.steamgriddb.com/api/v2). Não pesquisa jogos: dá mais opções de capa, feitas pela
// comunidade, no formato vertical das capas (600×900 e parecidos), quando a pessoa pede no formulário.
//
// Os termos de uso da SteamGridDB não permitem "uso automatizado" nem uso comercial. Por isso esta fonte só
// responde à ação coverOptions, chamada por um clique da pessoa ("Mais opções"), nunca pela busca de capas em
// lote, e cada resposta fica no cache. O nome de quem fez cada imagem vai junto (author), para o crédito.
//
// A chave fica só no secret STEAMGRIDDB_API_KEY da função e vai no cabeçalho Authorization (Bearer).
import { type GameResult, type Provider, ProviderError } from './types.ts';

type Env = (name: string) => string | undefined;

const API = 'https://www.steamgriddb.com/api/v2';
// Quantos jogos da pesquisa por nome entram (o primeiro pode não ser o certo) e quantas capas de cada um.
const GAMES = 2;
const GRIDS_PER_GAME = 8;
// Consultas por dia (cada clique em "Mais opções" conta uma), se o secret SGDB_DAILY_CAP não disser outro número.
const DEFAULT_DAILY_CAP = 200;
// Capas verticais, estáticas e sem conteúdo adulto, humor ou risco de epilepsia (marcados pela comunidade).
const GRID_FILTERS = {
  dimensions: '600x900,342x482,660x930',
  types: 'static',
  nsfw: 'false',
  humor: 'false',
  epilepsy: 'false',
  limit: String(GRIDS_PER_GAME),
};

function retryAfter(response: Response) {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 60;
}

export function createSgdbProvider(options: { env: Env; fetch?: typeof fetch }): Provider {
  const { env, fetch: doFetch = fetch } = options;
  const apiKey = () => env('STEAMGRIDDB_API_KEY') || '';
  const cap = Number(env('SGDB_DAILY_CAP'));

  // GET na API. 404 (nada encontrado) devolve null.
  async function get(path: string, query: Record<string, string> = {}) {
    const url = new URL(`${API}${path}`);
    url.search = new URLSearchParams(query).toString();
    let response: Response;
    try {
      response = await doFetch(url, { headers: { Authorization: `Bearer ${apiKey()}` } });
    } catch {
      throw new ProviderError('A SteamGridDB não respondeu. Tente novamente.', 'unavailable');
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new ProviderError('A SteamGridDB limitou as consultas. Tente novamente em breve.', 'limit', retryAfter(response));
    // Chave recusada: desliga por uma hora, para não insistir com uma chave errada.
    if (response.status === 401 || response.status === 403) throw new ProviderError('A SteamGridDB recusou a chave.', 'limit', 3600);
    if (!response.ok) throw new ProviderError('A SteamGridDB não conseguiu concluir a consulta. Tente novamente.', 'unavailable');
    const data = await response.json();
    return data?.success === false ? null : data;
  }

  async function coverOptions(query: string): Promise<GameResult[]> {
    const found = await get(`/search/autocomplete/${encodeURIComponent(query)}`);
    const games = (Array.isArray(found?.data) ? found.data : []).slice(0, GAMES) as Record<string, unknown>[];
    const options: GameResult[] = [];
    for (const game of games) {
      const id = Number(game.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const grids = await get(`/grids/game/${id}`, GRID_FILTERS);
      const release = Number(game.release_date);
      for (const grid of (Array.isArray(grids?.data) ? grids.data : []) as Record<string, unknown>[]) {
        // thumb: a miniatura (267×400 nas capas verticais), perto do tamanho da capa da IGDB no cartão.
        const thumb = String(grid.thumb || grid.url || '');
        if (!thumb.startsWith('https://')) continue;
        options.push({
          id,
          name: String(game.name || ''),
          first_release_date: Number.isFinite(release) && release > 0 ? release : null,
          genres: [],
          platforms: [],
          coverImage: null,
          coverUrl: thumb,
          summary: '',
          source: 'sgdb',
          author: String((grid.author as { name?: unknown } | undefined)?.name || '').slice(0, 60) || undefined,
        });
      }
    }
    return options;
  }

  return {
    name: 'sgdb',
    dailyCap: Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_DAILY_CAP,
    configured: () => Boolean(apiKey()),
    coverOptions,
  };
}
