// Backup da coleção em JSON: exportar para arquivo e importar substituindo a coleção.
import { commit } from './db.js';
import { todayLocal } from './format.js';
import { normalizeGames } from './model.js';
import { notify } from './render.js';
import { state } from './state.js';

export function exportBackup() {
  const data = JSON.stringify({ app: 'Rey Collection', version: 1, exportedAt: new Date().toISOString(), games: state.games }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `rey-collection-${todayLocal()}.json`;
  link.click();
  // Liberar a URL logo após o clique pode cancelar o download em alguns navegadores (Safari, Firefox).
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Backup exportado com sucesso.');
}

// Aceita tanto o formato exportado ({ games: [...] }) quanto uma lista pura.
export async function importBackup(file) {
  let items;
  try {
    const data = JSON.parse(await file.text());
    items = Array.isArray(data) ? data : data?.games;
    if (!Array.isArray(items)) throw new Error('sem lista de jogos');
  } catch {
    notify('Arquivo inválido. Use um backup JSON da Rey Collection.');
    return;
  }
  const imported = normalizeGames(items);
  const skipped = items.length - imported.length;
  if (!imported.length) {
    notify('Nenhum jogo válido encontrado no arquivo.');
    return;
  }
  if (!confirm(`Importar ${imported.length} jogo(s)? A coleção atual será substituída.`)) return;
  if (!await commit(() => { state.games = imported; }, { replace: true })) {
    notify('Não foi possível salvar a importação no banco.');
    return;
  }
  notify(`${imported.length} jogos importados.${skipped ? ` ${skipped} item(ns) inválido(s) ignorado(s).` : ''}`);
}
