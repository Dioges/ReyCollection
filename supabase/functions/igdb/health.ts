// Disjuntor das fontes de jogos, guardado na tabela provider_state (ver supabase/schema.sql): diz se uma fonte
// pode ser usada agora e registra como foi cada consulta. Fica no banco, e não na memória, porque as instâncias
// da função duram pouco: uma instância nova já sabe que a fonte está com problema.
// Se o banco falhar, a fonte é liberada (acquire devolve 'ok'): um problema no banco não pode impedir a pesquisa.
import { authHeaders } from './cache.ts';

export type Availability = 'ok' | 'blocked' | 'quota';
export type Health = {
  acquire(provider: string, dailyCap: number | null): Promise<Availability>;
  report(provider: string, ok: boolean, blockSeconds?: number): Promise<void>;
};

export const alwaysAvailable: Health = { acquire: async () => 'ok', report: async () => {} };

export function createHealth(options: { url?: string; key: string | null; fetch?: typeof fetch; log?: (...args: unknown[]) => void }): Health {
  const { url, key, fetch: doFetch = fetch, log = console.error } = options;
  if (!url || !key) return alwaysAvailable;
  const rpc = (name: string, body: unknown) => doFetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: authHeaders(key), body: JSON.stringify(body),
  });
  return {
    async acquire(provider, dailyCap) {
      try {
        const response = await rpc('provider_acquire', { provider_name: provider, daily_cap: dailyCap });
        if (!response.ok) {
          log('provider_acquire', response.status, await response.text());
          return 'ok';
        }
        const status = await response.json();
        return status === 'blocked' || status === 'quota' ? status : 'ok';
      } catch (error) {
        log('provider_acquire', error);
        return 'ok';
      }
    },
    async report(provider, ok, blockSeconds) {
      try {
        const response = await rpc('provider_report', { provider_name: provider, ok, block_seconds: blockSeconds ?? null });
        if (!response.ok) log('provider_report', response.status, await response.text());
      } catch (error) {
        log('provider_report', error);
      }
    },
  };
}
