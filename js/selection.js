// Seleção de vários jogos da coleção para trocar a plataforma de todos de uma vez
// (ex.: arrumar nomes que vieram diferentes de uma importação).
import { commit } from './db.js';
import { $, esc } from './dom.js';
import { formPlatformGroups } from './platforms.js';
import { notify, render, renderCollection, visibleGames } from './render.js';
import { state } from './state.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Opções da nova plataforma: as da lista do formulário e, num grupo próprio, as da coleção que não estão nela
// (para juntar jogos num nome que já existe).
function fillPlatformOptions() {
  const groups = formPlatformGroups();
  const known = new Set(groups.flatMap(([, names]) => names));
  const extra = [...new Set(state.games.map((g) => g.platform).filter((name) => name && !known.has(name)))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (extra.length) groups.unshift(['Da sua coleção', extra]);
  const select = $('#bulk-platform');
  const value = select.value;
  select.innerHTML = '<option value="">Nova plataforma…</option>'
    + groups.map(([label, names]) => `<optgroup label="${esc(label)}">${names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</optgroup>`).join('');
  select.value = value;
}

export function startSelection() {
  state.selecting = true;
  state.selected.clear();
  fillPlatformOptions();
  $('#bulk-platform').value = '';
  renderCollection();
}

export function stopSelection() {
  state.selecting = false;
  state.selected.clear();
  renderCollection();
}

export function toggleSelected(id) {
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  renderCollection();
}

// Seleciona todos os jogos exibidos (com os filtros atuais) ou, se já estão todos, tira a seleção deles.
export function toggleAllVisible() {
  const ids = visibleGames().map((g) => g.id);
  const all = ids.length > 0 && ids.every((id) => state.selected.has(id));
  ids.forEach((id) => (all ? state.selected.delete(id) : state.selected.add(id)));
  renderCollection();
}

// Grava a plataforma de cada jogo (platforms: Map id → plataforma). Devolve o que foi trocado.
async function setPlatforms(platforms) {
  const now = Date.now();
  const changed = state.games.filter((g) => platforms.has(g.id) && g.platform !== platforms.get(g.id)).map((g) => g.id);
  if (!changed.length) return { ok: true, changed };
  const ok = await commit(() => {
    state.games = state.games.map((g) => (changed.includes(g.id) ? { ...g, platform: platforms.get(g.id), updatedAt: now } : g));
  }, { changed });
  return { ok, changed };
}

export async function applyBulkPlatform() {
  const platform = $('#bulk-platform').value;
  const selected = state.games.filter((g) => state.selected.has(g.id) && !g.wishlist);
  if (!selected.length) return notify('Selecione ao menos um jogo.');
  if (!platform) {
    $('#bulk-platform').focus();
    return notify('Escolha a nova plataforma.');
  }
  const previous = new Map(selected.filter((g) => g.platform !== platform).map((g) => [g.id, g.platform]));
  if (!previous.size) return notify(`Os jogos selecionados já estão em “${platform}”.`);

  const { ok, changed } = await setPlatforms(new Map([...previous.keys()].map((id) => [id, platform])));
  if (!ok) {
    if (!state.offline) notify('Não foi possível trocar a plataforma; os jogos voltaram ao que eram.');
    return;
  }
  stopSelection();
  render();
  notify(`${plural(changed.length, 'jogo passou', 'jogos passaram')} para “${platform}”.`, {
    label: 'Desfazer',
    onClick: () => undoBulkPlatform(previous, platform),
  });
}

// Desfaz a troca, só nos jogos que ainda estão na plataforma nova (um jogo editado depois fica como está).
async function undoBulkPlatform(previous, platform) {
  const restore = new Map([...previous].filter(([id]) => state.games.find((g) => g.id === id)?.platform === platform));
  const { ok } = await setPlatforms(restore);
  notify(ok ? 'Plataformas restauradas.' : 'Não foi possível restaurar as plataformas.');
}
