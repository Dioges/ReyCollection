// Ponto de entrada: liga os eventos da interface e conecta ao banco.
import './analytics.js';
import { exportBackup, importBackup } from './backup.js';
import { bindCoversDialog, choosePendingCover, openCoversDialog, startCovers, stopCovers } from './covers.js';
import { authenticate, commit, databaseError, initializeDatabase, refreshFromRemote, signOut } from './db.js';
import { chooseCover, closeDialog, openDialog, removeCover, searchCover, selectIgdbGame, showManualFields, submitGameForm } from './dialog.js';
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

// Devolve um jogo excluído à mesma posição da lista (botão Desfazer do aviso).
function restoreGame(game, index) {
  if (state.games.some((g) => g.id === game.id)) return;
  const restored = { ...game, updatedAt: Date.now() };
  commit(() => {
    const next = [...state.games];
    next.splice(Math.min(index, next.length), 0, restored);
    state.games = next;
  }, { changed: [game.id] }).then((ok) => notify(ok ? 'Jogo restaurado.' : 'Não foi possível restaurar o jogo.'));
}

// Exclui na hora, sem confirmação; o aviso oferece Desfazer por alguns segundos.
function deleteGame(game) {
  const index = state.games.findIndex((g) => g.id === game.id);
  commit(() => {
    state.games = state.games.filter((g) => g.id !== game.id);
  }, { deleted: [game.id] }).then((ok) => {
    if (!ok) {
      notify('Não foi possível excluir; o jogo foi restaurado.');
      return;
    }
    notify(`“${game.title}” excluído.`, { label: 'Desfazer', onClick: () => restoreGame(game, index) });
  });
}

function handleGameAction(button) {
  button.closest('.card-menu')?.removeAttribute('open');
  const game = state.games.find((g) => g.id === button.dataset.id);
  if (!game) return;
  if (button.dataset.action === 'edit') openDialog(game);
  if (button.dataset.action === 'wishlist') toggleWishlist(game);
  if (button.dataset.action === 'delete') deleteGame(game);
}

function setActivePlatform(platform) {
  state.activePlatform = platform;
  renderCollection();
  renderPlatforms();
}

// Fecha os menus "···" dos cards, exceto o que contém o clique (se houver).
function closeCardMenus(event) {
  const current = closest(event, '.card-menu');
  $$('.card-menu[open]').forEach((menu) => {
    if (menu !== current) menu.open = false;
  });
}

// Um único listener trata os cliques de toda a página (inclusive em elementos recriados pelo render).
function handleClick(event) {
  closeCardMenus(event);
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
    showView('colecao');
    setActivePlatform(state.activePlatform === target.dataset.platform ? '' : target.dataset.platform);
    setSidebarOpen(false);
    return;
  }
  if ((target = closest(event, '[data-chip]'))) return setActivePlatform(target.dataset.chip);
  if ((target = closest(event, '[data-action]'))) return handleGameAction(target);
  if ((target = closest(event, '[data-cover-index]'))) return chooseCover(Number(target.dataset.coverIndex));
  if (closest(event, '#cover-search')) return searchCover();
  if (closest(event, '#cover-remove')) return removeCover();
  if ((target = closest(event, '[data-cover-pending]'))) return choosePendingCover(target.dataset.coverPending);
  if (closest(event, '#covers-btn')) return openCoversDialog();
  if (closest(event, '#covers-start')) return startCovers();
  if (closest(event, '#covers-stop')) return stopCovers();
  if (closest(event, '#covers-close')) return $('#covers-dialog').close();

  if (closest(event, '#empty-add')) openDialog(null, state.activeView === 'wishlist');
  if (closest(event, '#add-game-top')) openDialog();
  if (closest(event, '#add-wishlist')) openDialog(null, true);
  if (closest(event, '#close-dialog') || closest(event, '#cancel-dialog')) closeDialog();
  if (closest(event, '#export-btn')) exportBackup();
  if (closest(event, '#import-btn')) $('#import-file').click();
  if (closest(event, '#clear-platform')) setActivePlatform('');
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
  if (event.key === 'Escape') {
    setSidebarOpen(false);
    closeCardMenus(event);
  }
}

function bindEvents() {
  bindCoversDialog();
  $('#account-button').addEventListener('click', () => {
    $('#account-auth-status').textContent = '';
    $('#account-dialog').showModal();
  });
  $('#account-dialog-close').addEventListener('click', () => $('#account-dialog').close());
  $$('#account-dialog [data-auth-action]').forEach((button) => button.addEventListener('click', () => authenticate(button.dataset.provider, button.dataset.authAction)));
  $('#sign-out-button').addEventListener('click', () => {
    if (confirm('Sair da conta neste dispositivo? Sua coleção continua salva na conta, e este navegador começará uma coleção nova.')) signOut();
  });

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
  $('#collection-platform-filter').addEventListener('change', (event) => setActivePlatform(event.target.value));
  ['#collection-genre-filter', '#status-filter', '#sort-select']
    .forEach((selector) => $(selector).addEventListener('change', renderCollection));

  // Ao voltar para a aba, busca alterações feitas em outro dispositivo.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshFromRemote();
  });

  // Voltar/avançar do navegador troca de tela (showView grava a tela atual no #hash da URL).
  window.addEventListener('hashchange', () => {
    const view = location.hash.replace('#', '');
    if (VIEWS.includes(view) && view !== state.activeView) showView(view);
  });
}

async function start() {
  // Sem escolha salva, segue o tema do sistema.
  const savedTheme = localStorage.getItem('rey-theme');
  if (savedTheme === 'dark' || (!savedTheme && matchMedia('(prefers-color-scheme: dark)').matches)) document.body.classList.add('dark');
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) $('#search-shortcut').textContent = '⌘ K';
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
