// O que toda fonte de jogos (IGDB, TheGamesDB, RAWG...) oferece à função. Cada fonte tem um adaptador em
// providers/ que conversa com a API dela e devolve os dados neste formato comum, para o resto da função
// (e o app) não precisar saber de onde vieram.

// Jogo encontrado numa pesquisa. O formato é o que o app já usa (o da IGDB), mais a fonte.
export type GameResult = {
  id: number;
  name: string;
  first_release_date: number | null;
  genres: string[];
  platforms: string[];
  coverImage: string | null; // id da imagem na IGDB
  coverUrl?: string | null; // endereço completo da capa, nas outras fontes (ex.: TheGamesDB)
  summary: string;
  source: string;
  author?: string; // quem fez a imagem (SteamGridDB), para dar o crédito
};

export type FilterOption = { id: number; name: string; generation?: number; platformType?: string };
export type Filters = { platforms: FilterOption[]; genres: FilterOption[]; themes: FilterOption[] };

export type SearchParams = { query: string; platform: string; genre: string; versions: boolean; limit: number };

export interface Provider {
  // Nome curto, usado no cache, no disjuntor e no campo source ("igdb", "tgdb"...).
  name: string;
  // Quantas consultas por dia o app pode fazer nesta fonte (null = sem cota).
  dailyCap: number | null;
  // A fonte tem as chaves de que precisa? Sem elas, é pulada.
  configured(): boolean;
  // O que a fonte sabe fazer. Uma fonte sem o método é pulada naquela ação.
  search?(params: SearchParams): Promise<GameResult[]>;
  coversById?(ids: number[]): Promise<Record<string, string>>;
  filters?(): Promise<Filters>;
  // Mais opções de capa para um nome, só quando a pessoa pede (botão no formulário), nunca na busca em lote.
  coverOptions?(query: string): Promise<GameResult[]>;
}

// Erro de uma fonte, com o tipo, para o disjuntor saber o que fazer:
// - limit: a própria fonte disse que o limite dela foi atingido (desliga pelo tempo pedido);
// - unavailable: fora do ar, erro de rede ou de autenticação (conta como falha).
export class ProviderError extends Error {
  constructor(message: string, readonly kind: 'limit' | 'unavailable', readonly retryAfter?: number) {
    super(message);
    this.name = 'ProviderError';
  }
}
