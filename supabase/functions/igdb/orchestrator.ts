// Orquestrador: tenta as fontes de jogos em ordem até uma responder ("fallback"), pulando as que o disjuntor
// desligou ou que gastaram a cota do dia, e registrando como foi cada consulta.
import type { Health } from './health.ts';
import { type GameResult, type Provider, ProviderError } from './providers/types.ts';

// Nenhuma fonte conseguiu responder. A mensagem é a do último erro de uma fonte (ex.: "A IGDB limitou as
// pesquisas…"), ou uma genérica se todas estavam desligadas.
export class NoProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoProviderError';
  }
}

export const NOT_CONFIGURED = 'Nenhuma fonte de jogos está configurada. Configure os secrets TWITCH_CLIENT_ID e TWITCH_CLIENT_SECRET no Supabase.';
export const ALL_UNAVAILABLE = 'As fontes de jogos estão indisponíveis no momento. Tente novamente em alguns minutos.';

type Options<T> = {
  // A fonte sabe fazer esta ação? (ex.: só a IGDB busca capas pelo id da IGDB)
  supports: (provider: Provider) => boolean;
  // Resultado vazio (nada encontrado): tenta a próxima fonte, mas fica com ele se nenhuma achar algo.
  isEmpty?: (result: T) => boolean;
};

export async function withFallback<T>(
  providers: Provider[],
  health: Health,
  call: (provider: Provider) => Promise<T>,
  { supports, isEmpty }: Options<T>,
): Promise<{ result: T; source: string }> {
  const candidates = providers.filter((provider) => provider.configured() && supports(provider));
  if (!candidates.length) throw new NoProviderError(NOT_CONFIGURED);
  let lastError: unknown = null;
  let empty: { result: T; source: string } | null = null;

  for (const provider of candidates) {
    if (await health.acquire(provider.name, provider.dailyCap) !== 'ok') continue;
    try {
      const result = await call(provider);
      await health.report(provider.name, true);
      if (isEmpty?.(result)) {
        empty ??= { result, source: provider.name };
        continue;
      }
      return { result, source: provider.name };
    } catch (error) {
      lastError = error;
      // Limite da própria fonte: desliga pelo tempo que ela pediu. Outras falhas: o banco conta e decide.
      const blockSeconds = error instanceof ProviderError && error.kind === 'limit' ? error.retryAfter ?? 60 : undefined;
      await health.report(provider.name, false, blockSeconds);
    }
  }

  if (empty) return empty;
  throw new NoProviderError(lastError instanceof Error ? lastError.message : ALL_UNAVAILABLE);
}

// Quando uma pesquisa conta como "nada encontrado" e passa para a próxima fonte: lista vazia ou, numa pesquisa
// para achar capas (covers), nenhum jogo com capa (a IGDB achou o jogo, mas sem capa: o TheGamesDB pode ter).
export const searchIsEmpty = (covers: boolean) => (list: GameResult[]) =>
  covers ? !list.some((game) => Boolean(game.coverImage || game.coverUrl)) : !list.length;
