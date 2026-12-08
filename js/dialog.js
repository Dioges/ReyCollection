// Formulário de jogo: inclusão (via pesquisa IGDB ou manual) e edição.
import { commit, databaseError } from './db.js';
import { $, esc } from './dom.js';
import { joinWithinLimit, todayLocal } from './format.js';
import { clearIgdbResults, getIgdbResult, loadIgdbFilters, populateIgdbFilters, searchCoverOptions, selectedFilterPlatform } from './igdb.js';
import { coverUrl, findDuplicate, isImageId, palettes } from './model.js';
import { formPlatformGroups, platformChoice } from './platforms.js';
import { notify } from './render.js';
import { state } from './state.js';

// Jogo da IGDB escolhido no formulário (ou o vínculo IGDB e a capa do jogo em edição): { id, coverImage }.
let selectedIgdbGame = null;
// Capa de outra fonte do jogo em edição ({ url, source }). Some quando se escolhe uma capa da IGDB ou se
// remove a capa; senão, é mantida ao salvar.
let externalCover = null;
// Resultados da busca de capa e identificador da busca mais recente (respostas antigas são descartadas).
let coverResults = [];
let coverSequence = 0;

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

// O campo "Finalizado em" aparece só com o status Finalizado. Com fill (a pessoa acabou de escolher o status),
// um campo vazio recebe a data de hoje; jogos finalizados antes deste campo existir ficam sem data até alguém preencher.
export function syncFinishedField(fill = false) {
  const finished = $('#game-status').value === 'Finalizado';
  $('#finished-field').classList.toggle('hidden', !finished);
  if (finished && fill && !$('#game-finished').value) $('#game-finished').value = todayLocal();
}

// Esconde a pesquisa IGDB e mostra os campos do formulário.
export function showManualFields() {
  $('#igdb-search-step').classList.add('hidden');
  $('#manual-game-fields').classList.remove('hidden');
  $('#manual-dialog-actions').classList.remove('hidden');
  $('#game-title').focus();
}

// options.searchCover: já abre buscando a capa (usado pela lista de jogos sem capa clara).
// options.purchase: "Comprei!" de um desejo; o formulário registra a compra e leva o jogo para a coleção.
export function openDialog(game = null, wishlist = false, options = {}) {
  const editing = Boolean(game);
  const purchase = Boolean(options.purchase && game?.wishlist);
  $('#game-form').reset();
  clearIgdbResults();
  selectedIgdbGame = game?.igdbId || game?.coverImage ? { id: game.igdbId, coverImage: game.coverImage } : null;
  externalCover = game?.coverUrl ? { url: game.coverUrl, source: game.coverSource } : null;
  resetCoverSearch();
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
  $('#game-finished').value = game?.finishedAt || '';
  syncFinishedField();
  $('#game-notes').value = game?.notes || '';
  $('#game-wishlist').checked = purchase ? false : game?.wishlist ?? wishlist;
  $('#game-digital').checked = game?.digital ?? false;
  // Um jogo que você já tem (ou que acabou de comprar) não volta para a lista de desejos.
  $('#game-wishlist').closest('label').classList.toggle('hidden', (editing && !game.wishlist) || purchase);
  if (purchase) {
    $('#game-date').value = todayLocal();
    $('#game-price').value = '';
  }

  $('#dialog-title').innerHTML = heading(purchase ? 'Registrar compra' : editing ? 'Editar jogo' : 'Adicionar jogo');
  $('#dialog-eyebrow').textContent = purchase ? 'SAIU DA LISTA DE DESEJOS' : editing ? 'ATUALIZE SUA COLEÇÃO' : 'SUA PRÓXIMA AVENTURA';
  $('#delete-game').classList.toggle('hidden', !editing || purchase);
  $('#delete-game').textContent = game?.wishlist ? 'Excluir da lista' : 'Excluir jogo';
  $('#submit-label').textContent = purchase ? 'Mover para a coleção' : editing ? 'Salvar alterações' : 'Adicionar à coleção';
  hideDuplicateWarning();
  renderCover();
  $('#game-dialog').showModal();
  const initialFocus = document.activeElement;
  if (!editing) {
    populateIgdbFilters();
    loadIgdbFilters();
  }
  // Leva o foco ao primeiro campo útil, mas só se ele não mudou nesse meio-tempo: quem já clicou em outro
  // campo e começou a digitar não pode ter o texto desviado para o título.
  setTimeout(() => {
    if (document.activeElement !== initialFocus) return;
    (purchase ? $('#game-price') : editing ? $('#game-title') : $('#igdb-search-input')).focus();
  }, 50);
  if (editing && options.searchCover) searchCover();
}

function resetCoverSearch() {
  coverSequence++;
  coverResults = [];
  $('#cover-results').innerHTML = '';
  $('#cover-results').classList.add('hidden');
  $('#cover-search').disabled = false;
}

// Mostra a capa escolhida (ou o aviso de capa gerada) e os botões de buscar e remover.
function renderCover(message = '') {
  const image = selectedIgdbGame?.coverImage;
  const hasCover = isImageId(image);
  $('#cover-preview').innerHTML = hasCover ? `<img src="${coverUrl(image, 't_cover_small_2x')}" alt="">` : '<span>Sem capa</span>';
  $('#cover-search').textContent = hasCover ? 'Trocar capa' : 'Buscar capa na IGDB';
  $('#cover-remove').classList.toggle('hidden', !hasCover);
  $('#cover-status').textContent = message || (hasCover ? 'Capa da IGDB.' : 'Sem capa, o jogo usa uma capa gerada com as cores dele.');
}

// Campo para repetir a busca da capa com outro nome, sem mexer no título do jogo.
const refineRow = (term) => '<div class="cover-refine"><input id="cover-query" type="search" maxlength="100" '
  + `value="${esc(term)}" aria-label="Nome para buscar a capa" placeholder="Outro nome para buscar">`
  + '<button type="button" class="cancel-button" id="cover-requery">Buscar de novo</button></div>';

function showRefine(term) {
  $('#cover-results').innerHTML = refineRow(term);
  $('#cover-results').classList.remove('hidden');
}

// Busca capas na IGDB pelo título (ou por term, o nome digitado no campo "Buscar de novo"). Só o nome conta: as
// opções vêm de todas as plataformas, porque a capa é do jogo e a da plataforma da coleção pode não existir.
// Cada busca conta no limite de pesquisas.
export async function searchCover(term) {
  const title = (term ?? $('#game-title').value).trim();
  const status = $('#cover-status');
  if (title.length < 2) {
    status.textContent = term === undefined ? 'Preencha o título para buscar a capa.' : 'Digite pelo menos 2 caracteres para buscar.';
    (term === undefined ? $('#game-title') : $('#cover-query')).focus();
    return;
  }
  resetCoverSearch();
  const sequence = coverSequence;
  $('#cover-search').disabled = true;
  status.textContent = 'Buscando capas na IGDB…';
  try {
    const games = (await searchCoverOptions(title)).filter((g) => isImageId(g.coverImage));
    if (sequence !== coverSequence) return;
    if (!games.length) {
      status.textContent = 'Nenhuma capa encontrada. Tente outro nome abaixo.';
      showRefine(title);
      $('#cover-query').focus();
      return;
    }
    coverResults = games;
    status.textContent = `Escolha a capa (${games.length} resultado${games.length > 1 ? 's' : ''}, de todas as plataformas).`;
    $('#cover-results').innerHTML = refineRow(title) + games.map((g, index) => {
      const year = g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : '';
      const details = [year, (g.platforms || []).join(', ')].filter(Boolean).join(' · ');
      return `<button type="button" class="cover-option" data-cover-index="${index}" title="${esc(g.name)}">`
        + `<img src="${coverUrl(g.coverImage, 't_cover_small_2x')}" alt="" loading="lazy"><strong>${esc(g.name)}</strong><small>${esc(details)}</small></button>`;
    }).join('');
    $('#cover-results').classList.remove('hidden');
  } catch (error) {
    if (sequence !== coverSequence) return;
    status.textContent = databaseError(error);
    showRefine(title);
  } finally {
    if (sequence === coverSequence) $('#cover-search').disabled = false;
  }
}

// Usa a capa do resultado escolhido. Só é gravada ao salvar o formulário. Um jogo já vinculado à IGDB mantém
// o vínculo (a capa pode ser de outra edição); um jogo sem vínculo passa a ter o do resultado.
export function chooseCover(index) {
  const game = coverResults[index];
  if (!game) return;
  selectedIgdbGame = { id: selectedIgdbGame?.id || game.id, coverImage: game.coverImage };
  externalCover = null;
  resetCoverSearch();
  renderCover('Capa escolhida. Salve para gravar.');
}

export function removeCover() {
  selectedIgdbGame = selectedIgdbGame ? { ...selectedIgdbGame, coverImage: null } : null;
  externalCover = null;
  resetCoverSearch();
  renderCover('Capa removida. Salve para gravar.');
}

export function closeDialog() {
  $('#game-dialog').close();
}

// Preenche o formulário com um resultado da pesquisa IGDB.
export function selectIgdbGame(index) {
  const source = getIgdbResult(index);
  if (!source) return;
  selectedIgdbGame = { id: source.id, coverImage: source.coverImage };
  externalCover = null;
  $('#game-title').value = source.name || '';
  $('#game-genre').value = joinWithinLimit(source.genres || [], 200);
  const platform = platformChoice(source.platforms || [], selectedFilterPlatform());
  renderPlatformSelect(platform.value, platform.options);
  $('#game-status').value = 'Quero jogar';
  $('#game-finished').value = '';
  syncFinishedField();
  $('#game-rating').value = '';
  $('#game-price').value = '';
  $('#game-date').value = todayLocal();
  $('#game-notes').value = source.summary ? `Resumo IGDB: ${source.summary}`.slice(0, 500) : '';
  resetCoverSearch();
  renderCover();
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
    finishedAt: $('#game-status').value === 'Finalizado' ? $('#game-finished').value : '',
    notes: $('#game-notes').value.trim(),
    wishlist: $('#game-wishlist').checked,
    digital: $('#game-digital').checked,
    // Ao sair da lista de desejos, o jogo conta como adicionado à coleção agora (aparece nos recentes).
    addedAt: old && !(old.wishlist && !$('#game-wishlist').checked) ? old.addedAt || Date.now() : Date.now(),
    updatedAt: Date.now(),
    cover: old?.cover ?? Math.floor(Math.random() * palettes.length),
    igdbId: selectedIgdbGame?.id || null,
    coverImage: selectedIgdbGame?.coverImage || null,
    coverUrl: externalCover?.url || null,
    coverSource: externalCover?.source || null,
    // Ids do jogo nas outras fontes: o formulário não os altera.
    sources: old?.sources || {},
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
  if (old?.wishlist && !game.wishlist) notify(`“${game.title}” agora está na sua coleção.`);
  else notify(old ? 'Jogo atualizado com sucesso.' : game.wishlist ? 'Jogo adicionado à lista de desejos.' : 'Jogo adicionado à coleção.');
}
