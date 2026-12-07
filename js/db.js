// Persistência no Supabase: sessão (anônima ou com conta), sincronização e fila de gravação.
import { $, $$ } from './dom.js';
import { applyLocalChanges, captureGames, mergeByNewest, normalizeGames, revertOperation } from './model.js';
import { clearOfflineCopy, saveOfflineCopy } from './offline.js';
import { notify, render } from './render.js';
import { state } from './state.js';

const LEGACY_STORAGE_KEY = 'rey-collection-v1';
const PENDING_AUTH_KEY = 'rey-auth-pending-games';
const AUTH_STORAGE_KEY = 'rey-collection-auth';
const MAX_SYNC_ATTEMPTS = 3;

let client = null;
let ready = false;
let user = null;
let saveQueue = Promise.resolve();
// Controle de sincronização: versão remota lida por último e alterações locais ainda não confirmadas.
let remoteVersion = null;
let replaceAll = false;
const changedIds = new Set();
const deletedIds = new Set();

export const getDatabaseClient = () => client;

export function databaseError(error) {
  if (error?.code === '23514') return 'A coleção passou do limite permitido (5.000 jogos).';
  return error?.message || 'Não foi possível conectar ao banco de dados.';
}

function readStoredArray(storage, key) {
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Armazenamento indisponível ou conteúdo corrompido: tratado como vazio.
  }
  return null;
}

function createClient() {
  const config = window.REY_SUPABASE_CONFIG;
  if (!config?.url || !config?.anonKey || config.url.includes('SEU-PROJETO') || config.anonKey.includes('SUA_CHAVE')) {
    throw new Error('Configure URL e chave publicável do Supabase em supabase-config.js.');
  }
  if (!window.supabase?.createClient) throw new Error('Não foi possível carregar o cliente do Supabase. Verifique sua conexão.');
  return window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH_STORAGE_KEY },
  });
}

async function getOrCreateSession() {
  const { data: { session }, error } = await client.auth.getSession();
  if (error) throw error;
  if (session) return session;
  const result = await client.auth.signInAnonymously();
  if (result.error) throw new Error(`Não foi possível iniciar a sessão anônima. Ative o acesso anônimo no Supabase. ${result.error.message}`);
  return result.data.session;
}

// Conecta, carrega a coleção e resolve três casos de origem dos dados:
// volta de um login (jogos guardados antes do redirecionamento), conta existente ou migração do localStorage antigo.
export async function initializeDatabase() {
  client = createClient();
  const session = await getOrCreateSession();
  user = session.user;
  const row = await fetchRemote(user.id);
  remoteVersion = row?.updated_at ?? null;
  const accountGames = normalizeGames(row?.games);
  const pendingGames = readStoredArray(sessionStorage, PENDING_AUTH_KEY);

  if (pendingGames) {
    const localGames = normalizeGames(pendingGames);
    state.games = mergeByNewest(localGames, accountGames);
    localGames.forEach((g) => changedIds.add(g.id));
    await syncNow();
    sessionStorage.removeItem(PENDING_AUTH_KEY);
  } else if (row) {
    state.games = accountGames;
  } else {
    const legacy = readStoredArray(localStorage, LEGACY_STORAGE_KEY);
    state.games = normalizeGames(legacy);
    if (state.games.length) {
      state.games.forEach((g) => changedIds.add(g.id));
      await syncNow();
    }
    if (legacy !== null) localStorage.removeItem(LEGACY_STORAGE_KEY);
  }

  // A sessão anônima tinha começado a entrar numa conta, mas o login não foi concluído e ela continua em uso:
  // desfaz a marca de coleção transferida, senão a limpeza automática poderia apagá-la.
  if (user.is_anonymous && row?.transferred_at) await setTransferred(user.id, false);

  ready = true;
  saveOfflineCopy(user.id, state.games);
  renderAccount();
  $('#save-status').textContent = '● Coleção sincronizada com o banco';
  client.auth.onAuthStateChange(handleAuthChange);
}

// Sessão alterada fora desta aba: saída ou troca de conta em outra aba (o Supabase avisa todas as abas)
// ou sessão expirada. A coleção na tela deixa de ser a da sessão, então a página recarrega e começa de novo.
// Mudanças da própria conta (ex.: nome depois de vincular o Google) só atualizam o cartão da conta.
// Não chama o Supabase aqui dentro: o cliente proíbe chamadas aguardadas no callback.
function handleAuthChange(event, session) {
  if (!ready) return; // signOut() desta aba já cuidou da saída
  const sessionUser = session?.user;
  if (event === 'SIGNED_OUT' || !sessionUser || sessionUser.id !== user.id) {
    ready = false;
    clearOfflineCopy();
    $('#save-status').textContent = 'Sessão alterada; recarregando…';
    notify(event === 'SIGNED_OUT' ? 'Você saiu da conta em outra aba ou a sessão expirou. Recarregando…' : 'A conta foi trocada em outra aba. Recarregando…');
    setTimeout(() => location.reload(), 1800);
    return;
  }
  if (event === 'USER_UPDATED' || event === 'SIGNED_IN') {
    user = sessionUser;
    renderAccount();
  }
}

// Marca (ou desmarca) a coleção anônima como levada para uma conta. A marca permite que
// cleanup-anonymous.sql apague a sessão anônima abandonada. Falhar aqui não impede o login:
// no pior caso a sessão anônima fica guardada, como antes.
async function setTransferred(userId, transferred) {
  const { error } = await client.from('collections')
    .update({ transferred_at: transferred ? new Date().toISOString() : null })
    .eq('user_id', userId);
  if (error) console.error('transferred_at', error);
}

function renderAccount() {
  const anonymous = !user || user.is_anonymous === true;
  const meta = user?.user_metadata || {};
  const name = meta.full_name || meta.name || user?.email || 'Conta conectada';
  $('#account-name').textContent = anonymous ? 'Salvar coleção' : name;
  $('#account-status').textContent = anonymous ? 'Vincule Google ou Apple' : 'Conta conectada';
  $('#account-avatar').textContent = anonymous ? 'R' : String(name).trim().charAt(0).toLocaleUpperCase('pt-BR') || 'R';

  // Com conta conectada, a janela mostra só a conta e o botão Sair. Vincular ou entrar em outra conta
  // a partir dela misturaria as coleções. Sem conta, não há Sair: a coleção anônima ficaria inacessível.
  $('#account-dialog-title').innerHTML = `${anonymous ? 'Acesse sua coleção' : 'Sua conta'}<span class="heading-dot" aria-hidden="true">.</span>`;
  $('#account-dialog-copy').textContent = anonymous
    ? 'Vincule sua coleção atual a uma conta para acessá-la em outros dispositivos. Se já possui uma conta, entre nela e seus jogos serão combinados.'
    : 'Sua coleção está salva nesta conta e pode ser acessada em outros dispositivos. Ao sair, este navegador começa uma coleção nova e vazia.';
  $('#signed-in-label').textContent = anonymous ? '' : `Conectado como ${user.email || name}`;
  $('#signed-in-group').classList.toggle('hidden', anonymous);
  $('#link-group').classList.toggle('hidden', !anonymous);
  $('#signin-group').classList.toggle('hidden', !anonymous);
}

// Sai da conta só neste dispositivo e recarrega a página: na volta, initializeDatabase cria uma
// sessão anônima nova, com a coleção vazia. A coleção continua salva na conta.
export async function signOut() {
  const status = $('#account-auth-status');
  const button = $('#sign-out-button');
  if (!client) return;
  button.disabled = true;
  status.textContent = 'Saindo…';
  ready = false; // bloqueia novas alterações enquanto sai
  await saveQueue; // espera a gravação em andamento terminar para não perder alterações
  // scope "local": encerra só esta sessão; o padrão ("global") desconectaria também os outros dispositivos.
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) {
    // Sem rede o servidor não confirma a saída; a sessão local é descartada mesmo assim.
    console.error('signOut', error);
    localStorage.removeItem(AUTH_STORAGE_KEY);
  }
  sessionStorage.removeItem(PENDING_AUTH_KEY);
  clearOfflineCopy();
  location.reload();
}

// mode "link": vincula a conta à sessão anônima atual (mantém a coleção).
// Outro mode: entra numa conta existente; os jogos locais são guardados e combinados na volta.
export async function authenticate(provider, mode) {
  const status = $('#account-auth-status');
  if (!client) {
    status.textContent = 'O banco ainda não está conectado. Atualize a página e tente novamente.';
    return;
  }
  const buttons = $$('#account-dialog [data-auth-action]');
  buttons.forEach((button) => { button.disabled = true; });
  status.textContent = 'Redirecionando para autenticação…';
  try {
    const options = { redirectTo: `${location.origin}${location.pathname}` };
    if (mode === 'link') {
      const { error } = await client.auth.linkIdentity({ provider, options });
      if (error) throw error;
    } else {
      sessionStorage.setItem(PENDING_AUTH_KEY, JSON.stringify(state.games));
      if (user?.is_anonymous) await setTransferred(user.id, true);
      const { error } = await client.auth.signInWithOAuth({ provider, options });
      if (error) throw error;
    }
  } catch (error) {
    if (mode !== 'link' && user?.is_anonymous) await setTransferred(user.id, false);
    status.textContent = databaseError(error);
    buttons.forEach((button) => { button.disabled = false; });
  }
}

// select('*') para não quebrar se a coluna transferred_at ainda não existir (schema.sql não reexecutado).
async function fetchRemote(userId) {
  const { data, error } = await client.from('collections').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

// Grava apenas se o banco ainda estiver na versão lida por último; devolve false em caso de conflito.
async function writeRemote(userId, list) {
  const updated_at = new Date().toISOString();
  const table = client.from('collections');
  const query = remoteVersion === null
    ? table.insert({ user_id: userId, games: list, updated_at })
    : table.update({ games: list, updated_at }).eq('user_id', userId).eq('updated_at', remoteVersion);
  const { data, error } = await query.select('updated_at');
  if (error) {
    if (error.code === '23505') return false; // outra aba/dispositivo criou a linha antes
    throw error;
  }
  if (!data?.length) return false;
  remoteVersion = data[0].updated_at;
  return true;
}

async function syncNow() {
  const { data } = await client.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) throw new Error('Sua sessão expirou. Recarregue a aplicação para reconectar.');
  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt++) {
    const changed = new Set(changedIds);
    const deleted = new Set(deletedIds);
    const forceReplace = replaceAll;
    const snapshot = JSON.parse(JSON.stringify(state.games));
    if (await writeRemote(userId, snapshot)) {
      changed.forEach((id) => changedIds.delete(id));
      deleted.forEach((id) => deletedIds.delete(id));
      if (forceReplace) replaceAll = false;
      return;
    }
    // Conflito: outro dispositivo gravou antes. Relê o banco e reaplica as alterações locais pendentes.
    const row = await fetchRemote(userId);
    remoteVersion = row?.updated_at ?? null;
    if (!forceReplace) {
      state.games = applyLocalChanges(normalizeGames(row?.games), state.games, changedIds, deletedIds);
      if (ready) {
        render();
        notify('A coleção foi alterada em outro dispositivo; as mudanças foram combinadas.');
      }
    }
  }
  throw new Error('A coleção está sendo alterada em outro dispositivo. Tente novamente.');
}

// Enfileira uma gravação. O rollback roda dentro da fila, antes da próxima gravação começar,
// para que ela não envie ao banco uma alteração que já falhou.
function save(rollback) {
  if (!ready || !client) {
    $('#save-status').textContent = 'Banco indisponível; alterações não foram sincronizadas';
    rollback?.();
    return Promise.resolve(false);
  }
  const pending = saveQueue.then(() => syncNow().catch((error) => {
    rollback?.();
    throw error;
  }));
  saveQueue = pending.catch(() => {});
  return pending.then(
    () => {
      $('#save-status').textContent = '● Coleção salva no banco';
      saveOfflineCopy(user.id, state.games);
      return true;
    },
    (error) => {
      $('#save-status').textContent = `Falha ao salvar: ${databaseError(error)}`;
      return false;
    },
  );
}

export const OFFLINE_MESSAGE = 'Sem conexão: a coleção está só para leitura até a internet voltar.';

// Aplica uma alteração (mutate deve reatribuir state.games), mostra na tela e grava.
// Se a gravação falhar, desfaz só os jogos desta operação, preservando alterações feitas depois dela.
export async function commit(mutate, { changed = [], deleted = [], replace = false } = {}) {
  if (state.offline) {
    notify(OFFLINE_MESSAGE);
    return false;
  }
  const ids = [...new Set([...changed, ...deleted])];
  const previous = state.games;
  const before = captureGames(state.games, ids);
  mutate();
  const after = captureGames(state.games, ids);
  changed.forEach((id) => changedIds.add(id));
  deleted.forEach((id) => deletedIds.add(id));
  if (replace) replaceAll = true;
  render();

  const rollback = () => {
    if (replace) {
      state.games = previous;
      replaceAll = false;
      return;
    }
    const result = revertOperation(state.games, before, after);
    state.games = result.games;
    result.reverted.forEach((id) => {
      changedIds.delete(id);
      deletedIds.delete(id);
    });
  };

  if (await save(rollback)) return true;
  render();
  return false;
}

const REFRESH_INTERVAL = 5000;
let lastRefresh = 0;

// Relê a coleção do banco (ex.: ao voltar para a aba) e mostra alterações feitas em outro dispositivo.
// Roda na fila de gravação, para não competir com uma gravação em andamento; alterações locais ainda não
// confirmadas são reaplicadas sobre a versão nova, como na resolução de conflitos.
export function refreshFromRemote() {
  if (!ready || !client || Date.now() - lastRefresh < REFRESH_INTERVAL) return Promise.resolve(false);
  lastRefresh = Date.now();
  const pending = saveQueue.then(async () => {
    const { data } = await client.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return false;
    const row = await fetchRemote(userId);
    if (!row || row.updated_at === remoteVersion) return false;
    remoteVersion = row.updated_at;
    state.games = applyLocalChanges(normalizeGames(row.games), state.games, changedIds, deletedIds);
    saveOfflineCopy(user.id, state.games);
    render();
    notify('A coleção foi atualizada com alterações de outro dispositivo.');
    return true;
  }).catch((error) => {
    console.error('refreshFromRemote', error); // sem rede, por exemplo: tenta de novo na próxima volta à aba
    return false;
  });
  saveQueue = pending;
  return pending;
}
