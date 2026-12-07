// Backup da coleção em JSON: exportar para arquivo e importar mesclando com a coleção ou substituindo-a.
// A importação também aceita o CSV exportado pelo app GameEye.
import { commit } from './db.js';
import { todayLocal } from './format.js';
import { $ } from './dom.js';
import { gameEyeToGames, isGameEyeCsv } from './gameye.js';
import { mergeImport, normalizeGames, skipRegistered } from './model.js';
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

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const isFromGameEye = (game) => game.id.startsWith('gameeye-');

// Lê o arquivo escolhido: backup JSON da Rey Collection (o formato exportado, { games: [...] }, ou uma lista
// pura) ou CSV do GameEye. Devolve { games, source, ignored } ou { error }.
function readImportFile(text) {
  if (isGameEyeCsv(text)) {
    const result = gameEyeToGames(text);
    const games = normalizeGames(result.games);
    const ignored = [
      result.notGames && `${plural(result.notGames, 'console ou acessório ignorado', 'consoles e acessórios ignorados')}`,
      result.invalid + result.games.length - games.length && plural(result.invalid + result.games.length - games.length, 'linha inválida ignorada', 'linhas inválidas ignoradas'),
    ].filter(Boolean);
    return { games, source: 'GameEye', ignored };
  }
  let items;
  try {
    const data = JSON.parse(text);
    items = Array.isArray(data) ? data : data?.games;
    if (!Array.isArray(items)) throw new Error('sem lista de jogos');
  } catch {
    return { error: 'Arquivo inválido. Use um backup JSON da Rey Collection ou o CSV exportado pelo GameEye.' };
  }
  const games = normalizeGames(items);
  const skipped = items.length - games.length;
  return { games, source: '', ignored: skipped ? [plural(skipped, 'item inválido ignorado', 'itens inválidos ignorados')] : [] };
}

export async function importBackup(file) {
  const { games: imported, source, ignored, error } = readImportFile(await file.text());
  if (error) {
    notify(error);
    return;
  }
  if (!imported.length) {
    notify(`Nenhum jogo válido encontrado no arquivo.${ignored.length ? ` ${ignored.join('; ')}.` : ''}`);
    return;
  }
  const from = source ? ` do ${source}` : '';
  // Coleção vazia: não há o que perder, importa direto.
  const mode = state.games.length ? await askImportMode(imported.length, source, ignored) : 'replace';
  if (mode === 'merge') {
    // Do GameEye, pula os jogos que você já cadastrou à mão (mesmo título, plataforma e mídia).
    const { games, skipped } = source ? skipRegistered(state.games, imported, isFromGameEye) : { games: imported, skipped: [] };
    const result = mergeImport(state.games, games);
    const notes = [
      ...(skipped.length ? [plural(skipped.length, 'jogo já cadastrado pulado', 'jogos já cadastrados pulados')] : []),
      ...ignored,
    ];
    const extra = notes.length ? ` ${notes.join('; ')}.` : '';
    if (!result.added.length && !result.updated.length) {
      notify(`Nada a importar: a coleção já tem todos os jogos do arquivo, nas versões mais recentes.${extra}`);
      return;
    }
    if (!await commit(() => { state.games = result.games; }, { changed: [...result.added, ...result.updated] })) {
      notify('Não foi possível salvar a importação no banco.');
      return;
    }
    notify(`${plural(result.added.length, 'jogo novo', 'jogos novos')} e ${plural(result.updated.length, 'atualizado', 'atualizados')}${from}.${extra}`);
    return;
  }
  if (mode !== 'replace') return;
  if (!await commit(() => { state.games = imported; }, { replace: true })) {
    notify('Não foi possível salvar a importação no banco.');
    return;
  }
  notify(`${plural(imported.length, 'jogo importado', 'jogos importados')}${from}.${ignored.length ? ` ${ignored.join('; ')}.` : ''}`);
}

// Pergunta se o arquivo deve ser mesclado com a coleção ou substituí-la. Devolve 'merge', 'replace' ou ''
// (cancelado, inclusive com Esc).
function askImportMode(count, source, ignored) {
  const dialog = $('#import-dialog');
  $('#import-dialog-copy').textContent = `O arquivo${source ? ` do ${source}` : ''} tem ${plural(count, 'jogo', 'jogos')}`
    + `${ignored.length ? ` (${ignored.join('; ')})` : ''}. `
    + `Sua coleção atual tem ${state.games.length}, contando a lista de desejos.`
    + (source ? ' Ao mesclar, os jogos que você já cadastrou com o mesmo título, plataforma e mídia são pulados.' : '');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'cancel' ? '' : dialog.returnValue), { once: true });
  });
}
