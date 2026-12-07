// Ponto de entrada: liga os eventos da interface e conecta ao banco.
import { exportBackup, importBackup } from './backup.js';
import { authenticate, commit, databaseError, initializeDatabase } from './db.js';
import { closeDialog, openDialog, selectIgdbGame, showManualFields, submitGameForm } from './dialog.js';
import { $, $$ } from './dom.js';
import { searchIgdb } from './igdb.js';
import { notify, render, renderCollection, renderPlatforms, showView } from './render.js';
import { state, VIEWS } from './state.js';

const closest = (event, selector) => event.target.closest(selector);

function setSidebarOpen(open) {
  $('#sidebar').classList.toggle('open', open);
  $('#sidebar-scrim').classList.toggle('show', open);
}

function toggleWishlist(game) {
  const wishlist = !game.wishlist;
  commit(() => {
    state.games = state.games.map((g) => (g.id === game.id ? { ...g, wishlist, updatedAt: Date.now() } : g));
  }, { changed: [game.id] }).then((ok) => notify(ok
    ? (wishlist ? 'Adicionado à lista de desejos.' : 'Removido da lista de desejos.')
    : 'Não foi possível salvar; a alteração foi desfeita.'));
}

function deleteGame(game) {
  if (!confirm(`Excluir “${game.title}” da sua coleção?`)) return;
  commit(() => {
    state.games = state.games.filter((g) => g.id !== game.id);
  }, { deleted: [game.id] }).then((ok) => notify(ok ? 'Jogo excluído da coleção.' : 'Não foi possível excluir; o jogo foi restaurado.'));
}

function handleGameAction(button) {
  const game = state.games.find((g) => g.id === button.dataset.id);
  if (!game) return;
  if (button.dataset.action === 'edit') openDialog(game);
  if (button.dataset.action === 'wishlist') toggleWishlist(game);
  if (button.dataset.action === 'delete') deleteGame(game);
}

// Um único listener trata os cliques de toda a página (inclusive em elementos recriados pelo render).
function handleClick(event) {
  let target;
  if ((target = closest(event, '[data-igdb-select]'))) return selectIgdbGame(Number(target.dataset.igdbSelect));
  if (closest(event, '#manual-entry-button')) return showManualFields();
  if ((target = closest(event, '[data-view]'))) {
    event.preventDefault();
    showView(target.dataset.view);
    setSidebarOpen(false);
    return;
  }
  if ((target = closest(event, '[data-go]'))) return showView(target.dataset.go);
  if ((target = closest(event, '[data-platform]'))) {
    state.activePlatform = state.activePlatform === target.dataset.platform ? '' : target.dataset.platform;
    showView('colecao');
    renderCollection();
    return;
  }
  if ((target = closest(event, '[data-chip]'))) {
    state.activePlatform = target.dataset.chip;
    renderCollection();
    return;
  }
  if ((target = closest(event, '[data-action]'))) return handleGameAction(target);

  if (closest(event, '#empty-add')) openDialog(null, state.activeView === 'wishlist');
  if (closest(event, '#add-game-top') || closest(event, '#add-game-mobile')) openDialog();
  if (closest(event, '#add-wishlist')) openDialog(null, true);
  if (closest(event, '#close-dialog') || closest(event, '#cancel-dialog')) closeDialog();
  if (closest(event, '#export-btn')) exportBackup();
  if (closest(event, '#import-btn')) $('#import-file').click();
  if (closest(event, '#clear-platform')) {
    state.activePlatform = '';
    renderCollection();
    renderPlatforms();
  }
  if (closest(event, '#view-toggle')) {
    state.listView = !state.listView;
    renderCollection();
  }
  if (closest(event, '#menu-toggle')) setSidebarOpen(true);
  if (closest(event, '#sidebar-scrim')) setSidebarOpen(false);
  if (closest(event, '#theme-toggle')) {
    document.body.classList.toggle('dark');
    localStorage.setItem('rey-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
  }
}

function handleKeydown(event) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    showView('colecao');
    $('#search-input').focus();
  }
  if (event.key === 'Escape') setSidebarOpen(false);
}

function bindEvents() {
  $('#account-button').addEventListener('click', () => {
    $('#account-auth-status').textContent = '';
    $('#account-dialog').showModal();
  });
  $('#account-dialog-close').addEventListener('click', () => $('#account-dialog').close());
  $$('#account-dialog [data-auth-action]').forEach((button) => button.addEventListener('click', () => authenticate(button.dataset.provider, button.dataset.authAction)));

  document.addEventListener('click', handleClick);
  document.addEventListener('keydown', handleKeydown);
  $('#game-form').addEventListener('submit', submitGameForm);

  $('#igdb-search-submit').addEventListener('click', searchIgdb);
  $('#igdb-search-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      searchIgdb();
    }
  });

  $('#import-file').addEventListener('change', (event) => {
    if (event.target.files[0]) importBackup(event.target.files[0]);
    event.target.value = '';
  });
  $('#search-input').addEventListener('input', renderCollection);
  ['#collection-platform-filter', '#collection-genre-filter', '#status-filter', '#sort-select']
    .forEach((selector) => $(selector).addEventListener('change', renderCollection));

  // Voltar/avançar do navegador troca de tela (showView grava a tela atual no #hash da URL).
  window.addEventListener('hashchange', () => {
    const view = location.hash.replace('#', '');
    if (VIEWS.includes(view) && view !== state.activeView) showView(view);
  });
}

async function start() {
  if (localStorage.getItem('rey-theme') === 'dark') document.body.classList.add('dark');
  bindEvents();
  const initial = location.hash.replace('#', '');
  const initialView = VIEWS.includes(initial) ? initial : 'inicio';
  $('#save-status').textContent = 'Conectando ao banco de dados…';
  try {
    await initializeDatabase();
  } catch (error) {
    $('#save-status').textContent = `Banco não configurado ou indisponível: ${databaseError(error)}`;
    state.games = [];
  }
  render();
  showView(initialView);
}

start();
