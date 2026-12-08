// Ponto de entrada: liga os eventos da interface e conecta ao banco.
import './analytics.js';
import { exportBackup, importBackup } from './backup.js';
import { bindCoversDialog, choosePendingCover, openCoversDialog, pickPendingCover, retryPendingCovers, startCovers, stopCovers, togglePendingCover } from './covers.js';
import { authenticate, commit, databaseError, initializeDatabase, OFFLINE_MESSAGE, refreshFromRemote, signOut } from './db.js';
import { chooseCover, closeDialog, moreCovers, openDialog, removeCover, searchCover, selectIgdbGame, showManualFields, submitGameForm, syncFinishedField } from './dialog.js';
import { $, $$ } from './dom.js';
import { searchIgdb } from './igdb.js';
import { normalizeGames } from './model.js';
import { readOfflineCopy, registerServiceWorker } from './offline.js';
import { notify, render, renderCollection, renderPlatforms, showView } from './render.js';
import { applyBulkPlatform, startSelection, stopSelection, toggleAllVisible, toggleSelected } from './selection.js';
import { state, VIEWS } from './state.js';

const closest = (event, selector) => event.target.closest(selector);

function setSidebarOpen(open) {
  $('#sidebar').classList.toggle('open', open);
  $('#sidebar-scrim').classList.toggle('show', open);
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
      if (!state.offline) notify('Não foi possível excluir; o jogo foi restaurado.');
      return;
    }
    notify(`“${game.title}” excluído.`, { label: 'Desfazer', onClick: () => restoreGame(game, index) });
  });
}

function handleGameAction(button) {
  const game = state.games.find((g) => g.id === button.dataset.id);
  if (!game) return;
  if (button.dataset.action === 'edit') openDialog(game);
  if (button.dataset.action === 'select') toggleSelected(game.id);
  // Comprei!: abre o formulário para registrar a compra (data e valor); o jogo só muda ao salvar.
  if (button.dataset.action === 'bought' && game.wishlist) openDialog(game, false, { purchase: true });
  if (button.dataset.action === 'delete') deleteGame(game);
}

function setActivePlatform(platform) {
  state.activePlatform = platform;
  renderCollection();
  renderPlatforms();
}

// Um único listener trata os cliques de toda a página (inclusive em elementos recriados pelo render).
// Sem conexão, a coleção fica só para leitura: as ações que gravam avisam antes de abrir qualquer janela.
// (Abrir um jogo continua possível, para ver os detalhes; salvar é bloqueado em commit.)
const WRITE_ACTIONS = '#add-game-top, #add-wishlist, #empty-add, #delete-game, [data-action="bought"], [data-tool="import"], [data-tool="covers"], [data-cover-pending], [data-cover-pick], #select-toggle, #bulk-apply';

function handleClick(event) {
  let target;
  if (state.offline && closest(event, WRITE_ACTIONS)) {
    notify(OFFLINE_MESSAGE);
    return;
  }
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
  if (closest(event, '#cover-requery')) return searchCover($('#cover-query').value);
  if (closest(event, '#cover-more')) return moreCovers();
  if (closest(event, '#cover-remove')) return removeCover();
  if ((target = closest(event, '[data-cover-pending]'))) return togglePendingCover(target.dataset.coverPending);
  if ((target = closest(event, '[data-cover-pick]'))) return pickPendingCover(target.dataset.coverPick, Number(target.dataset.index));
  if ((target = closest(event, '[data-cover-form]'))) return choosePendingCover(target.dataset.coverForm);
  // Ferramentas da coleção, na janela do perfil.
  if ((target = closest(event, '[data-tool]'))) {
    $('#account-dialog').close();
    if (target.dataset.tool === 'export') exportBackup();
    if (target.dataset.tool === 'import') $('#import-file').click();
    if (target.dataset.tool === 'covers') openCoversDialog();
    return;
  }
  // Excluir, no formulário de edição.
  if (closest(event, '#delete-game')) {
    const game = state.games.find((g) => g.id === $('#game-id').value);
    closeDialog();
    if (game) deleteGame(game);
    return;
  }
  // Seleção de vários jogos da coleção.
  if (closest(event, '#select-toggle')) return state.selecting ? stopSelection() : startSelection();
  if (closest(event, '#select-cancel')) return stopSelection();
  if (closest(event, '#select-all')) return toggleAllVisible();
  if (closest(event, '#bulk-apply')) return applyBulkPlatform();
  if (closest(event, '#covers-start')) return startCovers();
  if (closest(event, '#covers-stop')) return stopCovers();
  if (closest(event, '#covers-retry')) return retryPendingCovers();
  if (closest(event, '#covers-close')) return $('#covers-dialog').close();

  if (closest(event, '#empty-add')) openDialog(null, state.activeView === 'wishlist');
  if (closest(event, '#add-game-top')) openDialog();
  if (closest(event, '#add-wishlist')) openDialog(null, true);
  if (closest(event, '#close-dialog') || closest(event, '#cancel-dialog')) closeDialog();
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
  // Enter no campo "Buscar de novo" da capa busca, em vez de enviar o formulário do jogo.
  if (event.key === 'Enter' && event.target.id === 'cover-query') {
    event.preventDefault();
    searchCover(event.target.value);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    showView('colecao');
    $('#search-input').focus();
  }
  if (event.key === 'Escape') {
    setSidebarOpen(false);
    if (state.selecting && !document.querySelector('dialog[open]')) stopSelection();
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
  $('#game-status').addEventListener('change', () => syncFinishedField(true));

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
  ['#collection-genre-filter', '#status-filter', '#media-filter', '#sort-select']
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

// Sem banco (sem internet, por exemplo): mostra a última cópia da coleção salva neste navegador, só para leitura,
// e recarrega quando a conexão voltar.
function openOffline(copy) {
  state.offline = true;
  state.games = normalizeGames(copy.games);
  document.body.classList.add('offline');
  const when = new Date(copy.savedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  $('#save-status').textContent = `Sem conexão: cópia de ${when}, só para leitura`;
  notify('Sem conexão: mostrando a última cópia da coleção, só para leitura.');
  window.addEventListener('online', () => location.reload(), { once: true });
}

async function start() {
  registerServiceWorker();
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
    const copy = readOfflineCopy();
    if (copy) openOffline(copy);
    else {
      $('#save-status').textContent = `Banco não configurado ou indisponível: ${databaseError(error)}`;
      state.games = [];
    }
  }
  render();
  showView(initialView);
}

start();
