// Formulário de jogo: inclusão (via pesquisa IGDB ou manual) e edição.
import { commit } from './db.js';
import { $, esc } from './dom.js';
import { joinWithinLimit, todayLocal } from './format.js';
import { clearIgdbResults, getIgdbResult, loadIgdbFilters, populateIgdbFilters, selectedFilterPlatform } from './igdb.js';
import { findDuplicate, palettes } from './model.js';
import { formPlatformGroups, platformChoice } from './platforms.js';
import { notify } from './render.js';
import { state } from './state.js';

// Jogo da IGDB escolhido no formulário (ou o vínculo IGDB do jogo em edição).
let selectedIgdbGame = null;

const heading = (text) => `${text}<span class="heading-dot" aria-hidden="true">.</span>`;

// Monta o select de plataforma: consoles por geração, PC e Outro. As plataformas do jogo escolhido na IGDB
// (quando são várias) vêm primeiro, num grupo próprio. Uma plataforma fora da lista (ex.: um nome antigo
// ou raro vindo da IGDB) entra em "Outras", para o campo obrigatório não ficar vazio na edição.
function renderPlatformSelect(value = '', gamePlatforms = []) {
  const groups = formPlatformGroups();
  const known = new Set([...gamePlatforms, ...groups.flatMap(([, names]) => names)]);
  if (value && !known.has(value)) groups[groups.length - 1] = ['Outras', [value, ...groups[groups.length - 1][1]]];
  if (gamePlatforms.length > 1) groups.unshift(['Plataformas deste jogo', gamePlatforms]);
  const options = (names) => names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  const select = $('#game-platform');
  const placeholder = gamePlatforms.length > 1 && !value ? 'Escolha a plataforma deste jogo…' : 'Selecione...';
  select.innerHTML = `<option value="">${placeholder}</option>`
    + groups.map(([label, names]) => `<optgroup label="${esc(label)}">${options(names)}</optgroup>`).join('');
  select.value = value;
}

// Esconde a pesquisa IGDB e mostra os campos do formulário.
export function showManualFields() {
  $('#igdb-search-step').classList.add('hidden');
  $('#manual-game-fields').classList.remove('hidden');
  $('#manual-dialog-actions').classList.remove('hidden');
  $('#game-title').focus();
}

export function openDialog(game = null, wishlist = false) {
  const editing = Boolean(game);
  $('#game-form').reset();
  clearIgdbResults();
  selectedIgdbGame = game?.igdbId ? { id: game.igdbId, coverImage: game.coverImage } : null;
  $('#igdb-results').innerHTML = '';
  $('#igdb-search-status').textContent = 'A pesquisa usa o catálogo da IGDB.';
  $('#igdb-search-input').value = '';
  // Inclusão começa pela pesquisa IGDB; edição vai direto para os campos.
  $('#igdb-search-step').classList.toggle('hidden', editing);
  $('#manual-game-fields').classList.toggle('hidden', !editing);
  $('#manual-dialog-actions').classList.toggle('hidden', !editing);

  $('#game-id').value = game?.id || '';
  $('#game-title').value = game?.title || '';
  renderPlatformSelect(game?.platform || '');
  $('#game-genre').value = game?.genre || '';
  $('#game-status').value = game?.status || 'Quero jogar';
  $('#game-rating').value = game?.rating ?? '';
  $('#game-price').value = game?.price ?? '';
  $('#game-date').value = game?.date || todayLocal();
  $('#game-notes').value = game?.notes || '';
  $('#game-wishlist').checked = game?.wishlist ?? wishlist;
  $('#game-digital').checked = game?.digital ?? false;

  $('#dialog-title').innerHTML = heading(editing ? 'Editar jogo' : 'Adicionar jogo');
  $('#dialog-eyebrow').textContent = editing ? 'ATUALIZE SUA COLEÇÃO' : 'SUA PRÓXIMA AVENTURA';
  $('#submit-label').textContent = editing ? 'Salvar alterações' : 'Adicionar à coleção';
  hideDuplicateWarning();
  $('#game-dialog').showModal();
  if (!editing) {
    populateIgdbFilters();
    loadIgdbFilters();
  }
  setTimeout(() => (editing ? $('#game-title') : $('#igdb-search-input')).focus(), 50);
}

export function closeDialog() {
  $('#game-dialog').close();
}

// Preenche o formulário com um resultado da pesquisa IGDB.
export function selectIgdbGame(index) {
  const source = getIgdbResult(index);
  if (!source) return;
  selectedIgdbGame = source;
  $('#game-title').value = source.name || '';
  $('#game-genre').value = joinWithinLimit(source.genres || [], 200);
  const platform = platformChoice(source.platforms || [], selectedFilterPlatform());
  renderPlatformSelect(platform.value, platform.options);
  $('#game-status').value = 'Quero jogar';
  $('#game-rating').value = '';
  $('#game-price').value = '';
  $('#game-date').value = todayLocal();
  $('#game-notes').value = source.summary ? `Resumo IGDB: ${source.summary}`.slice(0, 500) : '';
  showManualFields();
  // Jogo em várias plataformas e sem filtro na pesquisa: a pessoa escolhe a sua.
  if (!platform.value && platform.options.length > 1) $('#game-platform').focus();
}

function readForm(old) {
  const id = $('#game-id').value;
  const rating = $('#game-rating').value;
  return {
    id: id || `game-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: $('#game-title').value.trim(),
    platform: $('#game-platform').value,
    genre: $('#game-genre').value.trim(),
    status: $('#game-status').value,
    rating: rating === '' ? '' : Number(rating),
    price: Number($('#game-price').value) || 0,
    date: $('#game-date').value,
    notes: $('#game-notes').value.trim(),
    wishlist: $('#game-wishlist').checked,
    digital: $('#game-digital').checked,
    addedAt: old?.addedAt || Date.now(),
    updatedAt: Date.now(),
    cover: old?.cover ?? Math.floor(Math.random() * palettes.length),
    igdbId: selectedIgdbGame?.id || old?.igdbId || null,
    coverImage: selectedIgdbGame?.coverImage || old?.coverImage || null,
  };
}

const duplicateWarning = () => $('#duplicate-warning');

function hideDuplicateWarning() {
  const warning = duplicateWarning();
  warning.classList.add('hidden');
  warning.textContent = '';
  delete warning.dataset.confirmedFor;
}

// Avisa se o jogo parece já estar cadastrado na mesma mídia (só ao adicionar, ou ao trocar título, plataforma
// ou mídia na edição).
// O primeiro envio mostra o aviso; enviar de novo sem mudar título, plataforma e mídia confirma, porque
// ter duas cópias do mesmo jogo pode ser intencional. Devolve true se pode gravar.
function confirmDuplicate(old, game) {
  if (old && old.title === game.title && old.platform === game.platform && Boolean(old.digital) === game.digital) return true;
  const duplicate = findDuplicate(state.games, game);
  if (!duplicate) return true;
  const warning = duplicateWarning();
  const key = `${game.title}\n${game.platform}\n${game.digital}`;
  if (warning.dataset.confirmedFor === key) return true;
  warning.dataset.confirmedFor = key;
  const where = duplicate.wishlist ? 'na sua lista de desejos' : 'na sua coleção';
  warning.textContent = `Você já tem “${duplicate.title}” (${duplicate.platform}${duplicate.digital ? ', digital' : ''}) ${where}. Clique de novo para salvar mesmo assim.`;
  warning.classList.remove('hidden');
  $('#submit-label').textContent = old ? 'Salvar mesmo assim' : 'Adicionar mesmo assim';
  return false;
}

export async function submitGameForm(event) {
  event.preventDefault();
  const id = $('#game-id').value;
  const old = state.games.find((g) => g.id === id);
  const game = readForm(old);
  if (!confirmDuplicate(old, game)) return;
  const saved = await commit(() => {
    state.games = old ? state.games.map((g) => (g.id === id ? game : g)) : [game, ...state.games];
  }, { changed: [game.id] });
  if (!saved) return;
  closeDialog();
  notify(old ? 'Jogo atualizado com sucesso.' : 'Jogo adicionado à coleção.');
}
