// Backup da coleção em JSON: exportar para arquivo e importar mesclando com a coleção ou substituindo-a.
import { commit } from './db.js';
import { todayLocal } from './format.js';
import { $ } from './dom.js';
import { mergeImport, normalizeGames } from './model.js';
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
  const ignored = skipped ? ` ${skipped} item(ns) inválido(s) ignorado(s).` : '';
  // Coleção vazia: não há o que perder, importa direto.
  const mode = state.games.length ? await askImportMode(imported.length, skipped) : 'replace';
  if (mode === 'merge') {
    const result = mergeImport(state.games, imported);
    if (!result.added.length && !result.updated.length) {
      notify('Nada a importar: a coleção já tem todos os jogos do arquivo, nas versões mais recentes.');
      return;
    }
    if (!await commit(() => { state.games = result.games; }, { changed: [...result.added, ...result.updated] })) {
      notify('Não foi possível salvar a importação no banco.');
      return;
    }
    notify(`${result.added.length} jogo(s) novo(s) e ${result.updated.length} atualizado(s).${ignored}`);
    return;
  }
  if (mode !== 'replace') return;
  if (!await commit(() => { state.games = imported; }, { replace: true })) {
    notify('Não foi possível salvar a importação no banco.');
    return;
  }
  notify(`${imported.length} jogos importados.${ignored}`);
}

// Pergunta se o backup deve ser mesclado com a coleção ou substituí-la. Devolve 'merge', 'replace' ou ''
// (cancelado, inclusive com Esc).
function askImportMode(count, skipped) {
  const dialog = $('#import-dialog');
  $('#import-dialog-copy').textContent = `O arquivo tem ${count} jogo(s)${skipped ? ` válido(s); ${skipped} item(ns) inválido(s) serão ignorados` : ''}. `
    + `Sua coleção atual tem ${state.games.length}, contando a lista de desejos.`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'cancel' ? '' : dialog.returnValue), { once: true });
  });
}
