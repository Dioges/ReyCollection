// Busca em lote das capas que faltam: pesquisa cada jogo sem capa na IGDB (pelo título e pela plataforma),
// aplica sozinha a capa quando o título bate e junta os demais numa lista para a pessoa escolher no formulário.
import { commit, databaseError } from './db.js';
import { openDialog } from './dialog.js';
import { $, esc } from './dom.js';
import { COVER_OPTIONS_LIMIT, fetchIgdbCovers, igdbPlatformFilter, searchIgdbGames } from './igdb.js';
import { coverUrl, isImageId, pickCover } from './model.js';
import { normalizeName } from './platforms.js';
import { notify } from './render.js';
import { state } from './state.js';

// Uma pesquisa a cada 3,2 s (até 19 por minuto), abaixo do limite de 20 por minuto da função igdb.
const PACE_MS = 3200;
// Grava a cada 10 capas encontradas, para não regravar a coleção inteira a cada jogo.
const SAVE_EVERY = 10;
const DAILY_LIMIT = 2000;
const DAILY_LIMIT_TEXT = DAILY_LIMIT.toLocaleString('pt-BR'); // "2.000"
// Erro passageiro (IGDB fora do ar, conexão instável): tenta de novo uma vez depois de RETRY_MS. Se falhar de
// novo, o jogo vai para a lista para escolher e a busca segue; MAX_FAILURES jogos seguidos com erro param a busca.
const RETRY_MS = 5000;
const MAX_FAILURES = 3;

let running = false;
let stopRequested = false;
// Jogos sem resultado claro na última busca (ids), para a pessoa escolher a capa. A lista fica guardada no
// navegador com o título e a plataforma da época: assim a próxima busca, mesmo depois de recarregar a página,
// não gasta pesquisas com eles; se o título ou a plataforma mudar, o jogo volta a ser pesquisado.
const PENDING_KEY = 'rey-covers-pending';
// id → { id, title, platform } de quando o jogo foi pesquisado.
let pendingSnapshot = readPendingSnapshot();
let pending = [...pendingSnapshot.keys()];
// Jogos da lista que foram parar nela por erro na pesquisa: a próxima busca tenta de novo.
let failedIds = new Set();
// Escolha na própria lista: resultados com capa de cada jogo (os da busca em lote, ou pesquisados ao abrir),
// o jogo aberto e a mensagem dele (pesquisando, erro).
const pendingResults = new Map();
let expanded = null;
let expandedNote = '';

const missing = () => state.games.filter((g) => !isImageId(g.coverImage));

function readPendingSnapshot() {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    return new Map((Array.isArray(list) ? list : []).filter((item) => typeof item?.id === 'string').map((item) => [item.id, item]));
  } catch {
    return new Map();
  }
}

function savePending() {
  const games = pending.map((id) => state.games.find((g) => g.id === id)).filter(Boolean);
  pendingSnapshot = new Map(games.map((g) => [g.id, pendingSnapshot.get(g.id) || { id: g.id, title: g.title, platform: g.platform }]));
  // Os que entraram por erro na pesquisa não ficam guardados: a próxima busca tenta de novo.
  const saved = [...pendingSnapshot.values()].filter((item) => !failedIds.has(item.id));
  try {
    if (saved.length) localStorage.setItem(PENDING_KEY, JSON.stringify(saved));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Sem armazenamento: a lista vale só até recarregar a página.
  }
}

// Continua na lista o jogo ainda sem capa, com o mesmo título e plataforma de quando foi pesquisado.
const stillPending = (g) => {
  const snapshot = pendingSnapshot.get(g.id);
  return !isImageId(g.coverImage) && (!snapshot || (snapshot.title === g.title && snapshot.platform === g.platform));
};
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
  // Jogos sem capa que ainda não passaram pela busca (os da lista para escolher já passaram, menos os que
  // entraram nela por erro na pesquisa).
  const count = missing().length - pending.filter((id) => !failedIds.has(id)).length;
  const minutes = Math.max(1, Math.ceil((count * PACE_MS) / 60000));
  $('#covers-copy').textContent = !count && pending.length
    ? 'A busca já passou por todos os jogos sem capa. Os da lista abaixo não tiveram um resultado claro: escolha a capa de cada um.'
    : count
    ? `${plural(count, 'jogo está sem capa', 'jogos estão sem capa')} (na coleção e na lista de desejos). A busca leva até ${minutes} min, porque a IGDB permite `
      + 'cerca de 20 pesquisas por minuto. As capas cujo título bate com o do jogo são aplicadas sozinhas; '
      + 'os outros jogos ficam numa lista para você escolher a capa.'
      + (count > DAILY_LIMIT ? ` O limite é de ${DAILY_LIMIT_TEXT} pesquisas por dia; o que faltar pode ser buscado amanhã.` : '')
    : 'Todos os jogos já têm capa.';
  $('#covers-start').classList.toggle('hidden', !count);
  $('#covers-start').textContent = 'Começar';
  $('#covers-stop').classList.add('hidden');
  $('#covers-progress').classList.add('hidden');
}

function renderProgress(done, total, found, note = '') {
  $('#covers-progress').classList.remove('hidden');
  const percent = total ? Math.round((done / total) * 100) : 0;
  $('#covers-bar').style.width = `${percent}%`;
  $('#covers-track').setAttribute('aria-valuenow', String(percent));
  $('#covers-count').textContent = note || `${done} de ${total} · ${plural(found, 'capa encontrada', 'capas encontradas')} · ${pending.length} para escolher`;
}

// Lista dos jogos sem resultado claro que continuam sem capa.
function renderPending() {
  const games = pending.map((id) => state.games.find((g) => g.id === id)).filter((g) => g && stillPending(g));
  pending = games.map((g) => g.id);
  savePending();
  const box = $('#covers-pending');
  box.classList.toggle('hidden', !games.length);
  if (!games.some((g) => g.id === expanded)) expanded = null;
  box.innerHTML = games.length
    ? `<p>Escolha a capa destes ${plural(games.length, 'jogo', 'jogos')}, sem resultado claro na IGDB:</p><ul>${games.map((g) => `<li>`
      + `<div class="pending-row"><span><strong>${esc(g.title)}</strong><small>${esc(g.platform)}</small></span>`
      + (running ? '' : `<button type="button" class="cancel-button" data-cover-pending="${esc(g.id)}" aria-expanded="${expanded === g.id}">${expanded === g.id ? 'Fechar' : 'Escolher capa'}</button>`)
      + `</div>${expanded === g.id ? pendingOptions(g) : ''}</li>`).join('')}</ul>`
      + (running ? '' : '<button type="button" class="text-button covers-retry" id="covers-retry">Pesquisar estes jogos de novo na próxima busca</button>')
    : '';
}

// Capas para escolher de um jogo da lista, com a opção de buscar por outro nome no formulário.
function pendingOptions(g) {
  const id = esc(g.id);
  const results = pendingResults.get(g.id);
  let body;
  if (expandedNote) body = `<p class="pending-note">${esc(expandedNote)}</p>`;
  else if (results?.length) {
    body = `<div class="pending-options">${results.map((r, index) => {
      const year = r.first_release_date ? new Date(r.first_release_date * 1000).getUTCFullYear() : '';
      return `<button type="button" class="cover-option" data-cover-pick="${id}" data-index="${index}" title="${esc(r.name)}">`
        + `<img src="${coverUrl(r.coverImage, 't_cover_small_2x')}" alt="" loading="lazy"><strong>${esc(r.name)}</strong><small>${esc(year)}</small></button>`;
    }).join('')}</div>`;
  } else body = '<p class="pending-note">Nenhuma capa encontrada com este título.</p>';
  return `${body}<button type="button" class="text-button pending-form" data-cover-form="${id}">Buscar por outro nome no formulário</button>`;
}

// Abre (ou fecha) a escolha de capa de um jogo da lista. As opções vêm só pelo nome, de todas as plataformas:
// as da busca em lote quando ela já pesquisou assim; senão (ou depois de recarregar a página), pesquisa (conta
// uma pesquisa no limite).
export async function togglePendingCover(id) {
  if (running) return;
  if (expanded === id) {
    expanded = null;
    renderPending();
    return;
  }
  const game = state.games.find((g) => g.id === id);
  if (!game) return;
  expanded = id;
  expandedNote = pendingResults.has(id) ? '' : 'Buscando capas na IGDB…';
  renderPending();
  if (pendingResults.has(id)) return;
  let note = '';
  try {
    pendingResults.set(id, withCover(await searchWithRetry(game.title, '', () => {}, { limit: COVER_OPTIONS_LIMIT })));
  } catch (error) {
    note = databaseError(error);
  }
  // Outro jogo pode ter sido aberto enquanto este pesquisava.
  if (expanded !== id) return;
  expandedNote = note;
  renderPending();
}

// Aplica a capa escolhida na lista. Um jogo já vinculado à IGDB mantém o vínculo.
export async function pickPendingCover(id, index) {
  const game = state.games.find((g) => g.id === id);
  const chosen = pendingResults.get(id)?.[index];
  if (!game || !chosen) return;
  const ok = await save(new Map([[id, { coverImage: chosen.coverImage, igdbId: game.igdbId || chosen.id }]]));
  if (!ok) return;
  expanded = null;
  renderIntro();
  notify(`Capa de “${game.title}” aplicada.`);
}

const withCover = (results) => (results || []).filter((r) => isImageId(r?.coverImage));

const stopped = () => Object.assign(new Error('Busca interrompida.'), { stopped: true });
const time = (date) => date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Pesquisa um jogo. Erros:
// - limite diário (429 com limit 'day'): para a busca na hora, dizendo quando ela pode continuar;
// - limite por minuto (429): espera o minuto acabar e tenta de novo, até duas vezes (sem o detalhe do limite,
//   de uma função igdb antiga, é tratado assim também);
// - sessão inválida (401/403): para a busca;
// - pesquisa recusada (400, ex.: título curto demais): o jogo vai para a lista, sem tentar de novo;
// - outros (IGDB fora do ar, conexão): tenta de novo uma vez; se falhar, o jogo vai para a lista (skippable).
async function searchWithRetry(title, filter, progressNote, options = {}) {
  let limitWaits = 0;
  let retried = false;
  for (;;) {
    try {
      return await searchIgdbGames(title, filter, options);
    } catch (error) {
      if (stopRequested) throw stopped();
      if (error.status === 429) {
        if (error.limit === 'day') {
          const reset = new Date(error.resetAt);
          if (!Number.isNaN(reset.getTime())) error.message = `Limite de ${DAILY_LIMIT_TEXT} pesquisas por dia atingido. A busca pode continuar a partir de ${time(reset)}.`;
          throw error;
        }
        if (limitWaits >= 2) throw error;
        limitWaits++;
        const untilReset = Date.parse(error.resetAt) - Date.now();
        const wait = Number.isFinite(untilReset) ? Math.min(61000, Math.max(2000, untilReset + 1000)) : 61000;
        progressNote(`Limite de pesquisas por minuto atingido; continuando em ${Math.ceil(wait / 1000)} s…`);
        await sleep(wait);
      } else if (error.status === 401 || error.status === 403) {
        throw error;
      } else if (error.status === 400 || retried) {
        throw Object.assign(error, { skippable: true });
      } else {
        retried = true;
        progressNote('A pesquisa falhou; tentando de novo…');
        await sleep(RETRY_MS);
      }
      if (stopRequested) throw stopped();
    }
  }
}

// Resultados da IGDB para um jogo na busca em lote: pela plataforma dele (para a capa aplicada sozinha ser a do
// jogo certo) e, se nada com capa aparecer (o nome da plataforma pode não bater com o da IGDB), de novo só pelo
// nome, já com as opções de escolha (todas as plataformas). Devolve { games, allPlatforms }.
async function searchFor(game, progressNote) {
  const filter = await igdbPlatformFilter(game.platform);
  if (filter) {
    const games = await searchWithRetry(game.title, filter, progressNote);
    if (games.some((r) => isImageId(r?.coverImage))) return { games, allPlatforms: false };
    await sleep(PACE_MS);
    if (stopRequested) throw stopped();
  }
  return { games: await searchWithRetry(game.title, '', progressNote, { limit: COVER_OPTIONS_LIMIT }), allPlatforms: true };
}

// Primeira etapa: capas dos jogos já vinculados à IGDB, pelo id (exato e com uma pesquisa para até 500 jogos).
// Devolve { igdbId: imageId }. Se a função igdb ainda não tiver essa ação (versão antiga) ou falhar, devolve {}
// e esses jogos seguem pela pesquisa por título.
const IDS_PER_REQUEST = 500;
async function coversOfLinkedGames(games) {
  const ids = [...new Set(games.map((g) => g.igdbId).filter(Boolean))];
  const covers = {};
  for (let i = 0; i < ids.length && !stopRequested; i += IDS_PER_REQUEST) {
    try {
      Object.assign(covers, await fetchIgdbCovers(ids.slice(i, i + IDS_PER_REQUEST)));
    } catch {
      break;
    }
    await sleep(PACE_MS);
  }
  return covers;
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
  // Na segunda vez, pula os jogos da lista para escolher (a busca deles daria o mesmo resultado),
  // menos os que entraram nela por erro na pesquisa.
  pending = pending.filter((id) => !failedIds.has(id));
  failedIds = new Set();
  const skip = new Set(pending);
  let queue = missing().filter((g) => !skip.has(g.id));
  const total = queue.length;
  const results = new Map();
  const updates = new Map();
  let done = 0;
  let found = 0;
  let failed = 0;
  let failuresInRow = 0;
  let error = null;
  renderProgress(0, total, 0);

  const linked = queue.filter((g) => g.igdbId);
  if (linked.length) {
    renderProgress(0, total, 0, 'Buscando as capas dos jogos já vinculados à IGDB…');
    const covers = await coversOfLinkedGames(linked);
    queue = queue.filter((g) => {
      if (!isImageId(covers[g.igdbId])) return true;
      updates.set(g.id, { coverImage: covers[g.igdbId] });
      found++;
      done++;
      return false;
    });
    renderProgress(done, total, found);
  }

  for (const game of queue) {
    if (stopRequested) break;
    // Cópias do mesmo jogo na mesma plataforma usam a mesma pesquisa.
    const key = `${normalizeName(game.title)}|${game.platform}`;
    if (!results.has(key)) {
      const started = Date.now();
      let failure = null;
      try {
        results.set(key, await searchFor(game, (note) => renderProgress(done, total, found, note)));
        failuresInRow = 0;
      } catch (caught) {
        failure = caught;
      }
      if (failure?.stopped) break;
      if (failure && (!failure.skippable || ++failuresInRow >= MAX_FAILURES)) {
        error = failure;
        break;
      }
      if (done + 1 < total) await sleep(PACE_MS - (Date.now() - started));
      if (failure) {
        // Erro só neste jogo: ele vai para a lista para escolher e a busca segue.
        failed++;
        pending.push(game.id);
        failedIds.add(game.id);
        done++;
        renderProgress(done, total, found);
        continue;
      }
    }
    const match = pickCover(game.title, results.get(key).games);
    if (match) {
      // Um jogo já vinculado à IGDB mantém o vínculo; só ganha a capa.
      updates.set(game.id, { coverImage: match.coverImage, igdbId: game.igdbId || match.id });
      found++;
    } else {
      pending.push(game.id);
      // Só guarda as opções quando já são de todas as plataformas; senão, a escolha pesquisa pelo nome.
      if (results.get(key).allPlatforms) pendingResults.set(game.id, withCover(results.get(key).games));
    }
    done++;
    renderProgress(done, total, found);
    if (updates.size >= SAVE_EVERY && !await save(updates)) {
      error = new Error('Não foi possível salvar as capas no banco.');
      break;
    }
  }
  if (!await save(updates)) error = error || new Error('Não foi possível salvar as capas no banco.');
  running = false;
  const summary = `${plural(found, 'capa aplicada', 'capas aplicadas')}${pending.length ? `; ${plural(pending.length, 'jogo para escolher', 'jogos para escolher')}` : ''}`
    + `${failed ? ` (${failed} por falha na pesquisa)` : ''}.`;
  renderIntro();
  renderProgress(done, total, found, error ? `${databaseError(error)} ${summary}` : `${stopRequested ? 'Busca interrompida' : 'Busca concluída'}: ${summary}`);
  if (!$('#covers-start').classList.contains('hidden')) $('#covers-start').textContent = 'Continuar a busca';
  notify(error ? `Busca de capas interrompida: ${summary}` : `Capas: ${summary}`);
}

// Tira os jogos da lista para escolher, para a próxima busca pesquisá-los de novo.
export function retryPendingCovers() {
  pending = [];
  pendingResults.clear();
  expanded = null;
  failedIds = new Set();
  pendingSnapshot = new Map();
  savePending();
  renderIntro();
}

export function stopCovers() {
  stopRequested = true;
  $('#covers-count').textContent = 'Parando…';
}

// Fecha a janela de capas e abre o jogo no formulário, já buscando a capa (para tentar outro nome).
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
