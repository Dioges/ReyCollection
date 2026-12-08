// Desenho da interface: cards, painéis, filtros da coleção, troca de tela e avisos.
import { $, $$, esc } from './dom.js';
import { money, shortTitle, slug, todayLocal } from './format.js';
import { platformIcon, platformTypeLabel } from './icons.js';
import { coverUrl, isCoverUrl, isImageId, palettes } from './model.js';
import { platformFamily } from './platforms.js';
import { state } from './state.js';
import { collectionStats, describeMonths, NO_DATE } from './stats.js';

const VIEW_TITLES = { inicio: 'Visão geral', colecao: 'Minha coleção', wishlist: 'Lista de desejos' };
const PLATFORM_BAR_COLORS = ['#d7be67', '#8dbf9b', '#b59ad8', '#de9b77'];

const owned = () => state.games.filter((g) => !g.wishlist);
const wishes = () => state.games.filter((g) => g.wishlist);
const newestFirst = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
const paletteOf = (g) => palettes[(Number(g.cover) || 0) % palettes.length];
const hasRating = (g) => g.rating !== '' && g.rating != null;

let toastTimer;
// Mostra um aviso. Com action ({ label, onClick }), o aviso ganha um botão (ex.: Desfazer) e fica mais tempo.
export function notify(message, action = null) {
  const toast = $('#toast');
  const hide = () => toast.classList.remove('show');
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  toast.replaceChildren(text);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      clearTimeout(toastTimer);
      hide();
      action.onClick();
    }, { once: true });
    toast.append(button);
  }
  toast.classList.toggle('has-action', Boolean(action));
  toast.classList.add('show');
  clearTimeout(toastTimer);
  // Mensagens longas ficam mais tempo na tela para dar tempo de ler.
  toastTimer = setTimeout(hide, Math.max(action ? 6000 : 2600, message.length * 60));
}

// Capa em formato de caixa de jogo: faixa com a plataforma em cima (cor da família, como a lombada) e, abaixo,
// a capa da IGDB inteira, a de outra fonte (coverUrl, um tamanho só) ou, sem elas, uma capa gerada com as cores
// do jogo e o título.
// A capa vem em dois tamanhos (264 e 528 px de largura) e o navegador escolhe pela largura do cartão e pela
// densidade da tela: na tela comum, a menor basta e carrega bem mais rápido.
// sizes: largura do cartão (na lista da coleção, a capa é uma miniatura de 74 px).
const COVER_SIZES = '(max-width: 560px) 46vw, (max-width: 1120px) 24vw, 190px';

function coverMarkup(g, sizes = COVER_SIZES) {
  const p = paletteOf(g);
  const face = isImageId(g.coverImage)
    ? `<img class="game-cover-image" src="${coverUrl(g.coverImage, 't_cover_big')}" srcset="${coverUrl(g.coverImage, 't_cover_big')} 264w, ${coverUrl(g.coverImage)} 528w" sizes="${sizes}" alt="Capa de ${esc(g.title)}" loading="lazy">`
    : isCoverUrl(g.coverUrl)
    ? `<img class="game-cover-image" src="${esc(g.coverUrl)}" alt="Capa de ${esc(g.title)}" loading="lazy">`
    : `<div class="cover-art" aria-hidden="true" style="background:linear-gradient(145deg,${p[0]} 0%,${p[1]} 46%,${p[2]} 100%)">`
      + `<span class="art-ghost" aria-hidden="true">${esc(shortTitle(g.title).slice(0, 2).toUpperCase())}</span><i class="art-orb" aria-hidden="true"></i><i class="art-line" aria-hidden="true"></i></div>`
      + `<span class="cover-title" aria-hidden="true">${esc(shortTitle(g.title))}</span>`;
  return `<div class="game-cover family-${platformFamily(g.platform)}">`
    + `<div class="case-band" aria-hidden="true">${platformIcon(g.platform)}<span>${esc(g.platform)}</span></div>`
    + `<div class="cover-face" style="background:linear-gradient(145deg,${p[0]},${p[2]} 75%)">${face}`
    + (g.wishlist ? '<span class="wishlist-ribbon" role="img" aria-label="Na lista de desejos">♡</span>' : '')
    + '</div></div>';
}

// Jogos da coleção: status e nota. Desejos: botão "Comprei!", que leva o jogo para a coleção.
// Um jogo que você já tem não volta para a lista de desejos.
// Com selectable (modo de seleção da coleção), o clique marca o jogo em vez de abrir a edição.
function card(g, selectable = false, sizes = COVER_SIZES) {
  const id = esc(g.id);
  const selected = selectable && state.selected.has(g.id);
  const rating = hasRating(g) ? `<span aria-hidden="true">★</span> ${esc(g.rating)}` : 'Sem nota';
  const bottom = g.wishlist
    ? `<button type="button" class="bought-button" data-action="bought" data-id="${id}"><span aria-hidden="true">✓</span> Comprei!</button>`
    : `<span class="status-badge status-${esc(slug(g.status))}">${esc(g.status)}</span><span class="card-rating">${rating}</span>`;
  // O cartão inteiro abre a edição: um botão transparente cobre o cartão (o "Comprei!" fica por cima dele).
  const open = selectable
    ? `<button type="button" class="card-open" data-action="select" data-id="${id}" aria-pressed="${selected}" aria-label="Selecionar: ${esc(g.title)}"></button>`
      + '<span class="select-mark" aria-hidden="true">✓</span>'
    : `<button type="button" class="card-open" data-action="edit" data-id="${id}" aria-label="${g.wishlist ? 'Editar desejo' : 'Editar jogo'}: ${esc(g.title)}"></button>`;
  return `<article class="game-card${selected ? ' selected' : ''}" data-id="${id}">${open}`
    + `${coverMarkup(g, sizes)}<div class="game-info"><h3 class="game-title" title="${esc(g.title)}">${esc(g.title)}</h3>`
    + `<div class="game-meta">${esc(g.platform)}${g.digital ? ' · Digital' : ''}${g.genre ? ` · ${esc(g.genre)}` : ''}</div>`
    + `<div class="game-bottom">${bottom}</div></div></article>`;
}

// Textos fixos do próprio app (não recebem dados do usuário).
function empty(title, copy, button = '') {
  const action = button ? `<button class="add-button" id="empty-add"><span aria-hidden="true">＋</span> ${button}</button>` : '';
  return `<div class="empty-state"><div class="empty-icon" aria-hidden="true">✳</div><h3>${title}</h3><p>${copy}</p>${action}</div>`;
}

function renderStats() {
  const list = owned();
  const finished = list.filter((g) => g.status === 'Finalizado').length;
  const playing = list.filter((g) => g.status === 'Jogando').length;
  const value = list.reduce((sum, g) => sum + Number(g.price || 0), 0);
  $('#stat-total').textContent = list.length;
  $('#stat-finished').textContent = finished;
  $('#stat-playing').textContent = playing;
  $('#stat-value').textContent = money(value);
  $('#finished-progress').style.width = `${list.length ? (finished / list.length) * 100 : 0}%`;
  $('#nav-count').textContent = list.length;
  $('#collection-count').textContent = list.length;
}

export function renderPlatforms() {
  const list = owned();
  const counts = {};
  list.forEach((g) => { counts[g.platform] = (counts[g.platform] || 0) + 1; });
  const ranking = Object.entries(counts).sort((a, b) => b[1] - a[1]);

  $('#platform-list').innerHTML = ranking.length
    ? ranking.map(([platform, count]) => `<button class="nav-link platform-link ${state.activePlatform === platform ? 'active' : ''}" data-platform="${esc(platform)}">`
      + `<span class="platform-symbol" aria-hidden="true" title="${esc(platformTypeLabel(platform))}">${platformIcon(platform)}</span> ${esc(platform)}<span class="platform-number">${count}</span></button>`).join('')
    : '<div style="font-size:12px;color:#737983;padding:8px 12px">Adicione jogos para ver plataformas.</div>';

  $('#platform-summary').innerHTML = ranking.length
    ? ranking.slice(0, 4).map(([platform, count], i) => {
      const percent = Math.round((count / list.length) * 100);
      return `<div class="platform-row"><span class="platform-logo" aria-hidden="true" title="${esc(platformTypeLabel(platform))}">${platformIcon(platform)}</span><div>`
        + `<div class="platform-info"><span>${esc(platform)}</span><span>${count} ${count === 1 ? 'jogo' : 'jogos'}</span></div>`
        + `<div class="platform-track"><i style="width:${percent}%;background:${PLATFORM_BAR_COLORS[i]}"></i></div></div>`
        + `<span class="platform-count">${percent}%</span></div>`;
    }).join('')
    : '<div class="wishlist-empty">Sua coleção ainda não tem jogos.</div>';
}

// Painel "Seus números": linhas com barra proporcional ao maior valor (no máximo MAX_ROWS; o resto vira "Outras").
const MAX_ROWS = 6;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const number = (value, digits = 1) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function barList(groups, { value, detail, label = (g) => g.key, others = 'Outras', empty }) {
  if (!groups.length) return `<div class="wishlist-empty">${empty}</div>`;
  let rows = groups;
  if (groups.length > MAX_ROWS) {
    const rest = groups.slice(MAX_ROWS - 1);
    rows = [...groups.slice(0, MAX_ROWS - 1), {
      key: others, other: true, total: rest.reduce((s, g) => s + g.total, 0), count: rest.reduce((s, g) => s + g.count, 0),
    }];
  }
  // A linha "Outras" soma vários grupos: não entra na escala, para não encolher as barras dos demais.
  const max = Math.max(...rows.filter((g) => !g.other).map(value)) || 1;
  const width = (g) => Math.min(100, Math.max(2, Math.round((value(g) / max) * 100)));
  return rows.map((g) => `<div class="bar-row${g.key === NO_DATE || g.other ? ' muted' : ''}"><div class="platform-info"><span>${esc(label(g))}</span><span>${esc(detail(g))}</span></div>`
    + `<div class="platform-track"><i style="width:${width(g)}%"></i></div></div>`).join('');
}

function renderNumbers() {
  const stats = collectionStats(state.games, todayLocal());
  const games = (g) => plural(g.count, 'jogo', 'jogos');
  $('#spending-year').innerHTML = barList(stats.spendingByYear, {
    value: (g) => g.total, detail: (g) => `${money(g.total)} · ${games(g)}`, others: 'Anos anteriores',
    empty: 'Informe o valor pago dos jogos para ver quanto gastou em cada ano.',
  });
  $('#spending-platform').innerHTML = barList(stats.spendingByPlatform, {
    value: (g) => g.total, detail: (g) => `${money(g.total)} · ${games(g)}`,
    empty: 'Informe o valor pago dos jogos para ver os gastos por plataforma.',
  });
  const undated = stats.finishedByYear.find((g) => g.key === NO_DATE);
  $('#finished-year').innerHTML = barList(stats.finishedByYear, {
    value: (g) => g.count, detail: games, others: 'Anos anteriores',
    empty: 'Nenhum jogo finalizado ainda.',
  }) + (undated ? `<p class="stats-hint">Para ${undated.count === 1 ? 'o jogo finalizado' : 'os jogos finalizados'} sem data, preencha “Finalizado em” na edição.</p>` : '');

  const { rating, media, backlog } = stats;
  const owned = media.physical + media.digital;
  const physicalShare = owned ? Math.round((media.physical / owned) * 100) : 0;
  let pace;
  if (!backlog.queue) pace = 'Nenhum jogo esperando na fila.';
  else if (backlog.months === null) pace = 'Finalize jogos (com a data de término) para ver em quanto tempo a fila acaba.';
  else pace = `No ritmo dos últimos 12 meses (${plural(backlog.finishedLastYear, 'jogo finalizado', 'jogos finalizados')}), a fila acaba em ${describeMonths(backlog.months)}.`;
  $('#stats-summary').innerHTML = `<div class="summary-item"><span class="summary-label">Média das notas</span>`
    + `<strong class="summary-value" id="stats-rating">${rating.average === null ? '—' : number(rating.average)}</strong>`
    + `<small>${rating.count ? `de ${plural(rating.count, 'jogo avaliado', 'jogos avaliados')}` : 'Nenhum jogo com nota ainda.'}</small></div>`
    + `<div class="summary-item"><span class="summary-label">Físicos × digitais</span>`
    + `<div class="media-split" role="img" aria-label="${plural(media.physical, 'jogo físico', 'jogos físicos')} e ${plural(media.digital, 'digital', 'digitais')}"><i style="width:${physicalShare}%"></i></div>`
    + `<small id="stats-media"><i class="swatch physical" aria-hidden="true"></i>${plural(media.physical, 'físico', 'físicos')} · <i class="swatch digital" aria-hidden="true"></i>${plural(media.digital, 'digital', 'digitais')}</small></div>`
    + `<div class="summary-item"><span class="summary-label">Fila “Quero jogar”</span>`
    + `<strong class="summary-value" id="stats-queue">${backlog.queue}</strong>`
    + `<small id="stats-pace">${esc(pace)}${backlog.paused ? ` Há também ${plural(backlog.paused, 'jogo pausado', 'jogos pausados')}.` : ''}</small></div>`;
}

function renderWishlistPreview() {
  const preview = wishes().slice(0, 3);
  $('#wishlist-preview').innerHTML = preview.length
    ? `<div class="wishlist-preview-list">${preview.map((g) => {
      const p = paletteOf(g);
      return `<div class="wishlist-preview-item"><div class="wish-thumb" aria-hidden="true" style="background:linear-gradient(145deg,${p[0]},${p[2]})">${platformIcon(g.platform)}</div>`
        + `<div class="wish-text"><strong>${esc(g.title)}</strong><small>${esc(g.platform)}</small></div><span class="wish-heart" aria-hidden="true">♡</span></div>`;
    }).join('')}</div>`
    : '<div class="wishlist-empty">Ainda não há jogos na sua lista. Adicione o próximo que você quer jogar.</div>';
}

function renderHome() {
  // Cinco, uma linha inteira na tela larga; em telas menores o CSS esconde os que sobram da linha.
  const recent = owned().sort(newestFirst).slice(0, 5);
  $('#recent-grid').innerHTML = recent.length
    ? recent.map((g) => card(g)).join('')
    : empty('Sua coleção começa aqui', 'Adicione seu primeiro jogo e comece a organizar suas aventuras.', 'Adicionar jogo');
  renderWishlistPreview();
  renderNumbers();
}

const splitGenres = (genre) => (genre || '').split(',').map((name) => name.trim()).filter(Boolean);
const lower = (text) => text.toLocaleLowerCase('pt-BR');
const byName = (a, b) => a.localeCompare(b, 'pt-BR');

const ownedPlatforms = () => [...new Set(owned().map((g) => g.platform).filter(Boolean))].sort(byName);

// Recria as opções dos filtros de plataforma e gênero, mantendo a seleção atual quando ela ainda existe.
// O filtro de plataforma é um só (state.activePlatform), compartilhado pelo select, pelos chips e pela barra lateral.
function updateCollectionFilterOptions() {
  const list = owned();
  const platformSelect = $('#collection-platform-filter');
  const genreSelect = $('#collection-genre-filter');
  const genreValue = genreSelect.value;
  const platforms = ownedPlatforms();
  const genres = [...new Map(list.flatMap((g) => splitGenres(g.genre)).map((name) => [lower(name), name])).values()].sort(byName);
  const options = (names) => names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
  platformSelect.innerHTML = `<option value="">Todas as plataformas</option>${options(platforms)}`;
  genreSelect.innerHTML = `<option value="">Todos os gêneros</option>${options(genres)}`;
  // A plataforma filtrada deixou de existir (ex.: o último jogo dela foi excluído): o filtro é limpo.
  if (!platforms.includes(state.activePlatform)) state.activePlatform = '';
  platformSelect.value = state.activePlatform;
  if (genres.includes(genreValue)) genreSelect.value = genreValue;
}

const SORTERS = {
  title: (a, b) => byName(a.title, b.title),
  // Jogos sem nota vão para o fim; notas iguais ficam em ordem alfabética.
  rating: (a, b) => (hasRating(b) - hasRating(a)) || (Number(b.rating) - Number(a.rating)) || byName(a.title, b.title),
  value: (a, b) => Number(b.price || 0) - Number(a.price || 0),
};

export function visibleGames() {
  const query = lower($('#search-input').value.trim());
  const status = $('#status-filter').value;
  const genreFilter = lower($('#collection-genre-filter').value);
  let result = owned();
  if (state.activePlatform) result = result.filter((g) => g.platform === state.activePlatform);
  if (genreFilter) result = result.filter((g) => splitGenres(g.genre).some((name) => lower(name) === genreFilter));
  if (status) result = result.filter((g) => g.status === status);
  const media = $('#media-filter').value;
  if (media) result = result.filter((g) => Boolean(g.digital) === (media === 'digital'));
  if (query) result = result.filter((g) => lower(`${g.title} ${g.platform} ${g.genre} ${g.notes || ''}`).includes(query));
  return result.sort(SORTERS[$('#sort-select').value] || newestFirst);
}

// Barra do modo de seleção: quantos jogos estão marcados e se "Selecionar todos" vira "Limpar seleção".
// Jogos que deixaram a coleção (excluídos em outro dispositivo, por exemplo) saem da seleção.
function renderSelectionBar(visible) {
  const ownedIds = new Set(owned().map((g) => g.id));
  [...state.selected].forEach((id) => { if (!ownedIds.has(id)) state.selected.delete(id); });
  const toggle = $('#select-toggle');
  toggle.classList.toggle('active', state.selecting);
  toggle.setAttribute('aria-pressed', String(state.selecting));
  $('#selection-bar').classList.toggle('hidden', !state.selecting);
  if (!state.selecting) return;
  const count = state.selected.size;
  $('#selection-count').textContent = count ? `${count} ${count === 1 ? 'jogo selecionado' : 'jogos selecionados'}` : 'Escolha os jogos';
  const allVisible = visible.length > 0 && visible.every((g) => state.selected.has(g.id));
  $('#select-all').textContent = allVisible ? 'Limpar seleção' : 'Selecionar todos';
  $('#select-all').disabled = !visible.length;
  $('#bulk-apply').disabled = !count;
}

export function renderCollection() {
  updateCollectionFilterOptions();
  const visible = visibleGames();
  const ownedCount = owned().length;
  $('#collection-count').textContent = visible.length;
  $('#collection-count-label').textContent = visible.length === 1 ? 'jogo exibido' : 'jogos exibidos';
  const chips = [['Todos', ''], ...ownedPlatforms().map((p) => [p, p])];
  $('#filter-chips').innerHTML = chips
    .map(([label, platform]) => `<button class="filter-chip ${state.activePlatform === platform ? 'active' : ''}" data-chip="${esc(platform)}">${platform ? platformIcon(platform) : ''}${esc(label)}</button>`)
    .join('');
  const grid = $('#collection-grid');
  grid.classList.toggle('list-view', state.listView);
  grid.classList.toggle('selecting', state.selecting);
  renderSelectionBar(visible);
  grid.innerHTML = visible.length
    ? visible.map((g) => card(g, state.selecting, state.listView ? '74px' : COVER_SIZES)).join('')
    : empty('Nenhum jogo encontrado', ownedCount ? 'Tente ajustar os filtros ou a busca.' : 'Adicione seu primeiro jogo para começar sua coleção.', 'Adicionar jogo');
}

function renderWishlist() {
  const list = wishes().sort(newestFirst);
  $('#wishlist-grid').innerHTML = list.length
    ? list.map((g) => card(g)).join('')
    : empty('Sua lista está esperando por você', 'Salve aqui os jogos que quer conhecer em breve.', 'Adicionar desejo');
}

export function render() {
  renderStats();
  renderPlatforms();
  renderHome();
  renderCollection();
  renderWishlist();
}

export function showView(view) {
  state.activeView = view;
  // A seleção vale só para a tela da coleção.
  if (view !== 'colecao') {
    state.selecting = false;
    state.selected.clear();
  }
  $$('.view-section').forEach((section) => section.classList.toggle('hidden', section.id !== `view-${view}`));
  $$('.nav-link[data-view]').forEach((link) => link.classList.toggle('active', link.dataset.view === view));
  $('#breadcrumb-current').textContent = VIEW_TITLES[view];
  if (view === 'colecao') renderCollection();
  if (view === 'wishlist') renderWishlist();
  location.hash = view;
}
