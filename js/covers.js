// Busca em lote das capas que faltam: pesquisa cada jogo sem capa na IGDB (pelo título e pela plataforma),
// aplica sozinha a capa quando o título bate e junta os demais numa lista para a pessoa escolher no formulário.
import { commit, databaseError } from './db.js';
import { openDialog } from './dialog.js';
import { $, esc } from './dom.js';
import { igdbPlatformFilter, searchIgdbGames } from './igdb.js';
import { isImageId, pickCover } from './model.js';
import { normalizeName } from './platforms.js';
import { notify } from './render.js';
import { state } from './state.js';

// Uma pesquisa a cada 3,2 s (até 19 por minuto), abaixo do limite de 20 por minuto da função igdb.
const PACE_MS = 3200;
// Grava a cada 10 capas encontradas, para não regravar a coleção inteira a cada jogo.
const SAVE_EVERY = 10;
const DAILY_LIMIT = 300;

let running = false;
let stopRequested = false;
// Jogos sem resultado claro na última busca (ids), para a pessoa escolher a capa.
let pending = [];

const missing = () => state.games.filter((g) => !isImageId(g.coverImage));
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Espera, mas termina antes se a pessoa pedir para parar.
function sleep(ms) {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    const tick = () => (stopRequested || Date.now() >= end ? resolve() : setTimeout(tick, 200));
    tick();
  });
}

export function openCoversDialog() {
  if (!running) renderIntro();
  $('#covers-dialog').showModal();
}

function renderIntro() {
  renderPending();
  // Jogos sem capa que ainda não passaram pela busca (os da lista para escolher já passaram).
  const count = missing().length - pending.length;
  const minutes = Math.max(1, Math.ceil((count * PACE_MS) / 60000));
  $('#covers-copy').textContent = !count && pending.length
    ? 'A busca já passou por todos os jogos sem capa. Os da lista abaixo não tiveram um resultado claro: escolha a capa de cada um.'
    : count
    ? `${plural(count, 'jogo está sem capa', 'jogos estão sem capa')}. A busca leva até ${minutes} min, porque a IGDB permite `
      + 'cerca de 20 pesquisas por minuto. As capas cujo título bate com o do jogo são aplicadas sozinhas; '
      + 'os outros jogos ficam numa lista para você escolher a capa.'
      + (count > DAILY_LIMIT ? ` O limite é de ${DAILY_LIMIT} pesquisas por dia; o que faltar pode ser buscado amanhã.` : '')
    : 'Todos os jogos já têm capa.';
  $('#covers-start').classList.toggle('hidden', !count);
  $('#covers-start').textContent = 'Começar';
  $('#covers-stop').classList.add('hidden');
  $('#covers-progress').classList.add('hidden');
}

function renderProgress(done, total, found, note = '') {
  $('#covers-progress').classList.remove('hidden');
  $('#covers-bar').style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  $('#covers-count').textContent = note || `${done} de ${total} · ${plural(found, 'capa encontrada', 'capas encontradas')} · ${pending.length} para escolher`;
}

// Lista dos jogos sem resultado claro que continuam sem capa.
function renderPending() {
  const games = pending.map((id) => state.games.find((g) => g.id === id)).filter((g) => g && !isImageId(g.coverImage));
  pending = games.map((g) => g.id);
  const box = $('#covers-pending');
  box.classList.toggle('hidden', !games.length);
  box.innerHTML = games.length
    ? `<p>Escolha a capa destes ${plural(games.length, 'jogo', 'jogos')}, sem resultado claro na IGDB:</p><ul>${games.map((g) => `<li><span><strong>${esc(g.title)}</strong><small>${esc(g.platform)}</small></span>`
      + `<button type="button" class="cancel-button" data-cover-pending="${esc(g.id)}">Escolher capa</button></li>`).join('')}</ul>`
    : '';
}

// Pesquisa um jogo. No limite por minuto (429), espera 1 minuto e tenta de novo, até duas vezes; se o limite
// continuar (provavelmente o diário), desiste com a mensagem da função.
async function searchFor(game, progressNote) {
  const filter = await igdbPlatformFilter(game.platform);
  for (let attempt = 0; ; attempt++) {
    try {
      return await searchIgdbGames(game.title, filter);
    } catch (error) {
      if (error.status !== 429 || attempt >= 2 || stopRequested) throw error;
      progressNote('Limite de pesquisas por minuto atingido; continuando em 1 minuto…');
      await sleep(61000);
      if (stopRequested) throw Object.assign(new Error('Busca interrompida.'), { stopped: true });
    }
  }
}

// Aplica as capas encontradas. Só preenche jogos que continuam sem capa (a pessoa pode ter escolhido outra).
async function save(updates) {
  if (!updates.size) return true;
  const batch = new Map(updates);
  updates.clear();
  return commit(() => {
    state.games = state.games.map((g) => {
      const update = batch.get(g.id);
      return update && !isImageId(g.coverImage) ? { ...g, ...update, updatedAt: Date.now() } : g;
    });
  }, { changed: [...batch.keys()] });
}

export async function startCovers() {
  if (running) return;
  running = true;
  stopRequested = false;
  $('#covers-start').classList.add('hidden');
  $('#covers-stop').classList.remove('hidden');
  // Na segunda vez, pula os jogos da lista para escolher: a busca deles daria o mesmo resultado.
  const skip = new Set(pending);
  const queue = missing().filter((g) => !skip.has(g.id));
  const results = new Map();
  const updates = new Map();
  let done = 0;
  let found = 0;
  let error = null;
  renderProgress(0, queue.length, 0);
  for (const game of queue) {
    if (stopRequested) break;
    // Cópias do mesmo jogo na mesma plataforma usam a mesma pesquisa.
    const key = `${normalizeName(game.title)}|${game.platform}`;
    if (!results.has(key)) {
      const started = Date.now();
      try {
        results.set(key, await searchFor(game, (note) => renderProgress(done, queue.length, found, note)));
      } catch (failure) {
        if (!failure.stopped) error = failure;
        break;
      }
      if (done + 1 < queue.length) await sleep(PACE_MS - (Date.now() - started));
    }
    const match = pickCover(game.title, results.get(key));
    if (match) {
      updates.set(game.id, { coverImage: match.coverImage, igdbId: match.id });
      found++;
    } else {
      pending.push(game.id);
    }
    done++;
    renderProgress(done, queue.length, found);
    if (updates.size >= SAVE_EVERY && !await save(updates)) {
      error = new Error('Não foi possível salvar as capas no banco.');
      break;
    }
  }
  if (!await save(updates)) error = error || new Error('Não foi possível salvar as capas no banco.');
  running = false;
  const summary = `${plural(found, 'capa aplicada', 'capas aplicadas')}${pending.length ? `; ${plural(pending.length, 'jogo para escolher', 'jogos para escolher')}` : ''}.`;
  renderIntro();
  renderProgress(done, queue.length, found, error ? `${databaseError(error)} ${summary}` : `${stopRequested ? 'Busca interrompida' : 'Busca concluída'}: ${summary}`);
  if (!$('#covers-start').classList.contains('hidden')) $('#covers-start').textContent = 'Continuar a busca';
  notify(error ? `Busca de capas interrompida: ${summary}` : `Capas: ${summary}`);
}

export function stopCovers() {
  stopRequested = true;
  $('#covers-count').textContent = 'Parando…';
}

// Fecha a janela de capas e abre o jogo no formulário, já buscando a capa.
export function choosePendingCover(id) {
  const game = state.games.find((g) => g.id === id);
  if (!game) return;
  $('#covers-dialog').close();
  openDialog(game, game.wishlist, { searchCover: true });
}

// Fechar a janela (inclusive com Esc) para a busca.
export function bindCoversDialog() {
  $('#covers-dialog').addEventListener('close', () => {
    if (running) stopCovers();
  });
}
