// Formulário de jogo: inclusão (via pesquisa IGDB ou manual) e edição.
import { commit } from './db.js';
import { $ } from './dom.js';
import { joinWithinLimit, todayLocal } from './format.js';
import { clearIgdbResults, getIgdbResult, loadIgdbFilters, normalizedPlatform, populateIgdbFilters, selectedFilterPlatform } from './igdb.js';
import { palettes } from './model.js';
import { notify } from './render.js';
import { state } from './state.js';

// Jogo da IGDB escolhido no formulário (ou o vínculo IGDB do jogo em edição).
let selectedIgdbGame = null;

const heading = (text) => `${text}<span class="heading-dot" aria-hidden="true">.</span>`;

// Seleciona a plataforma no formulário, criando a opção se ela não estiver na lista fixa
// (ex.: "Super Nintendo" vindo da IGDB); sem isso o campo obrigatório ficava vazio na edição.
// Só uma opção extra existe por vez: a anterior é removida para a lista não crescer a cada uso.
function setPlatformValue(platform) {
  const select = $('#game-platform');
  select.querySelectorAll('option[data-extra]').forEach((option) => {
    if (option.value !== platform) option.remove();
  });
  if (platform && ![...select.options].some((option) => option.value === platform)) {
    const option = document.createElement('option');
    option.value = platform;
    option.textContent = platform;
    option.dataset.extra = '';
    select.append(option);
  }
  select.value = platform;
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
  setPlatformValue(game?.platform || '');
  $('#game-genre').value = game?.genre || '';
  $('#game-status').value = game?.status || 'Quero jogar';
  $('#game-rating').value = game?.rating ?? '';
  $('#game-price').value = game?.price ?? '';
  $('#game-date').value = game?.date || todayLocal();
  $('#game-notes').value = game?.notes || '';
  $('#game-wishlist').checked = game?.wishlist ?? wishlist;

  $('#dialog-title').innerHTML = heading(editing ? 'Editar jogo' : 'Adicionar jogo');
  $('#dialog-eyebrow').textContent = editing ? 'ATUALIZE SUA COLEÇÃO' : 'SUA PRÓXIMA AVENTURA';
  $('#submit-label').textContent = editing ? 'Salvar alterações' : 'Adicionar à coleção';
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
  setPlatformValue(normalizedPlatform(source.platforms || [], selectedFilterPlatform()));
  $('#game-status').value = 'Quero jogar';
  $('#game-rating').value = '';
  $('#game-price').value = '';
  $('#game-date').value = todayLocal();
  $('#game-notes').value = source.summary ? `Resumo IGDB: ${source.summary}`.slice(0, 500) : '';
  showManualFields();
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
    addedAt: old?.addedAt || Date.now(),
    updatedAt: Date.now(),
    cover: old?.cover ?? Math.floor(Math.random() * palettes.length),
    igdbId: selectedIgdbGame?.id || old?.igdbId || null,
    coverImage: selectedIgdbGame?.coverImage || old?.coverImage || null,
  };
}

export async function submitGameForm(event) {
  event.preventDefault();
  const id = $('#game-id').value;
  const old = state.games.find((g) => g.id === id);
  const game = readForm(old);
  const saved = await commit(() => {
    state.games = old ? state.games.map((g) => (g.id === id ? game : g)) : [game, ...state.games];
  }, { changed: [game.id] });
  if (!saved) return;
  closeDialog();
  notify(old ? 'Jogo atualizado com sucesso.' : 'Jogo adicionado à coleção.');
}
