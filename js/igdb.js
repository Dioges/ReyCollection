// Pesquisa na IGDB. Toda consulta passa pela Edge Function "igdb" do Supabase (local e publicado);
// os secrets da Twitch ficam só lá.
import { databaseError, getDatabaseClient } from './db.js';
import { $, esc } from './dom.js';
import { coverSrc } from './model.js';
import { canonicalPlatform, FIRST_GENERATION, GENERATION_LABELS, normalizeName, PLATFORM_GROUPS } from './platforms.js';

// [rótulo em português, tipo na IGDB (genre ou theme), nomes aceitos na IGDB]
const GENRE_CHOICES = [
  ['Ação', 'theme', ['Action']], ['Aventura', 'genre', ['Adventure']], ['Luta', 'genre', ['Fighting']],
  ['Tiro', 'genre', ['Shooter']], ['Plataforma', 'genre', ['Platform']], ['Quebra-cabeça', 'genre', ['Puzzle']],
  ['Corrida', 'genre', ['Racing']], ['RPG', 'genre', ['Role-playing (RPG)', 'RPG']], ['Simulação', 'genre', ['Simulator', 'Simulation']],
  ['Esportes', 'genre', ['Sport', 'Sports']], ['Estratégia', 'genre', ['Strategy']],
  ['Estratégia em tempo real', 'genre', ['Real Time Strategy (RTS)', 'Real-time Strategy (RTS)']],
  ['Estratégia por turnos', 'genre', ['Turn-based strategy (TBS)']], ['Tático', 'genre', ['Tactical']], ['Música', 'genre', ['Music']],
  ['Arcade', 'genre', ['Arcade']], ['Visual novel', 'genre', ['Visual Novel']], ['Cartas e tabuleiro', 'genre', ['Card & Board Game']],
  ['Point-and-click', 'genre', ['Point-and-click']], ['Hack and slash / Beat ’em up', 'genre', ["Hack and slash/Beat 'em up", 'Hack and slash']],
  ['Indie', 'genre', ['Indie']], ['Quiz e trivia', 'genre', ['Quiz/Trivia']], ['Pinball', 'genre', ['Pinball']],
  ['Terror', 'theme', ['Horror']], ['Sobrevivência', 'theme', ['Survival']], ['Mundo aberto', 'theme', ['Open world']], ['Sandbox', 'theme', ['Sandbox']],
];

let results = [];
let filterOptions = null;
let filterRequest = null;
// Identifica a pesquisa mais recente; respostas de pesquisas anteriores são descartadas.
let searchSequence = 0;

export const getIgdbResult = (index) => results[index];
// Limpa os resultados e descarta uma pesquisa ainda em andamento (ex.: o formulário foi reaberto).
export function clearIgdbResults() {
  results = [];
  searchSequence++;
  $('#igdb-search-submit').disabled = false;
}

// Nome da plataforma escolhida no filtro da pesquisa IGDB ('' se nenhuma).
export function selectedFilterPlatform() {
  return $('#igdb-platform-filter').selectedOptions[0]?.dataset.platformName || '';
}

async function invokeIgdb(body) {
  const client = getDatabaseClient();
  if (!client) throw new Error('O banco ainda não está conectado; a pesquisa na IGDB depende do Supabase.');
  const { data, error } = await client.functions.invoke('igdb', { body });
  if (!error) return data;
  // Troca a mensagem genérica "non-2xx status code" pela mensagem real devolvida pela função.
  let message = error.message;
  const status = error.context?.status;
  // No limite de pesquisas (429), a função diz qual foi: 'minute' ou 'day' (e quando volta, em resetAt).
  let limit;
  let resetAt;
  try {
    const payload = await error.context?.json?.();
    limit = payload?.limit;
    resetAt = payload?.resetAt;
    if (payload?.error) message = payload.error;
    else if (payload?.message) message = status === 401 ? 'Sessão inválida ou expirada. Recarregue a página e tente novamente.' : payload.message;
    console.error('IGDB Edge Function', status, payload);
  } catch {
    if (status) message = `O serviço da IGDB respondeu com erro (HTTP ${status}).`;
  }
  // O status permite tratar o limite de pesquisas (429) de forma diferente dos outros erros.
  throw Object.assign(new Error(message), { status, limit, resetAt });
}

// Filtro de plataforma da IGDB para uma plataforma da coleção: o id da IGDB quando a lista de plataformas
// já foi carregada (ex.: "PC" → "PC (Microsoft Windows)", "Mega Drive/Genesis" → "Sega Mega Drive/Genesis"),
// senão o nome. Plataformas fora da lista (ex.: "Outro") não filtram. Carregar a lista não gasta pesquisas.
export async function igdbPlatformFilter(platform) {
  if (!platform || platform === 'Outro') return '';
  if (!filterOptions) await loadIgdbFilters();
  const match = (filterOptions?.platforms || []).find((item) => canonicalPlatform(item.name) === platform);
  return match ? String(match.id) : `platform-name:${encodeURIComponent(platform)}`;
}

// Pesquisa de capas na IGDB: devolve a lista de jogos (cada um com id, name, platforms, coverImage...),
// incluindo edições e remasters cadastrados como versão de outro jogo (versions; uma função igdb antiga ignora).
// limit: quantos resultados (a função igdb aceita até 50; uma versão antiga ignora e devolve 12).
// Pesquisa feita para achar capas (covers): se a IGDB só tiver jogos sem capa, a função tenta o TheGamesDB.
// Esses resultados vêm com source 'tgdb' e a capa em coverUrl, e o id deles não é um id da IGDB.
export async function searchIgdbGames(query, platformFilter = '', { limit } = {}) {
  const data = await invokeIgdb({ action: 'search', q: query, platform: platformFilter, genre: '', versions: true, covers: true, ...(limit ? { limit } : {}) });
  return Array.isArray(data?.games) ? data.games : [];
}

// Opções para escolher a capa: só pelo nome, de todas as plataformas, com mais resultados.
export const COVER_OPTIONS_LIMIT = 30;
export const searchCoverOptions = (query) => searchIgdbGames(query, '', { limit: COVER_OPTIONS_LIMIT });

// Mais opções de capa para um nome, da SteamGridDB (ação coverOptions da função). Só para o botão "Mais opções"
// do formulário: os termos da SteamGridDB não permitem uso automatizado, então a busca em lote não chama isto.
export async function fetchMoreCoverOptions(query) {
  const data = await invokeIgdb({ action: 'coverOptions', q: query });
  return Array.isArray(data?.games) ? data.games : [];
}

// Capas de jogos já vinculados à IGDB, pelo id: devolve { [igdbId]: imageId } só com os que têm capa.
// Cada chamada (até 500 ids) conta como uma pesquisa no limite.
export async function fetchIgdbCovers(ids) {
  const data = await invokeIgdb({ action: 'covers', ids });
  return data?.covers && typeof data.covers === 'object' ? data.covers : {};
}

export function loadIgdbFilters() {
  if (filterOptions) {
    populateIgdbFilters();
    return Promise.resolve();
  }
  if (filterRequest) return filterRequest;
  $('#igdb-filter-status').textContent = 'Carregando filtros da IGDB…';
  filterRequest = (async () => {
    try {
      filterOptions = await invokeIgdb({ action: 'filters' });
      populateIgdbFilters();
      $('#igdb-filter-status').textContent = '';
    } catch (error) {
      $('#igdb-filter-status').textContent = databaseError(error);
    } finally {
      filterRequest = null;
    }
  })();
  return filterRequest;
}

function buildPlatformOptions() {
  const platforms = filterOptions?.platforms || [];
  const used = new Set();
  const groups = new Map();
  const groupFor = (generation) => {
    if (!groups.has(generation)) groups.set(generation, { label: GENERATION_LABELS[generation - FIRST_GENERATION] || `${generation}ª geração`, items: [] });
    return groups.get(generation);
  };
  const add = (generation, key, item) => {
    if (used.has(key)) return;
    used.add(key);
    groupFor(generation).items.push(item);
  };
  // Consoles que a IGDB informa com geração.
  platforms
    .filter((item) => Number.isInteger(Number(item.generation)) && Number(item.generation) >= FIRST_GENERATION && /console/i.test(item.platformType || ''))
    .forEach((item) => add(Number(item.generation), item.id, item));
  // Consoles da lista fixa, mesmo que a IGDB não tenha devolvido (ou ainda não tenha carregado).
  PLATFORM_GROUPS.forEach(([, systems], index) => systems.forEach((aliases) => {
    const match = platforms.find((item) => aliases.some((alias) => normalizeName(alias) === normalizeName(item.name)));
    const name = match?.name || aliases[0];
    const key = match?.id || `fallback:${normalizeName(name)}`;
    add(index + FIRST_GENERATION, key, { ...match, id: key, name, fallbackValue: `platform-name:${encodeURIComponent(name)}` });
  }));
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([, group]) => {
    const options = group.items.map((item) => `<option value="${item.fallbackValue || `platform-name:${encodeURIComponent(item.name)}`}" data-platform-name="${esc(item.name)}">${esc(item.name)}</option>`);
    return options.length ? `<optgroup label="${esc(group.label)}">${options.join('')}</optgroup>` : '';
  }).join('');
}

function buildGenreOptions() {
  return GENRE_CHOICES.map(([label, type, aliases]) => {
    const list = (type === 'genre' ? filterOptions?.genres : filterOptions?.themes) || [];
    const match = list.find((item) => aliases.some((alias) => normalizeName(alias) === normalizeName(item.name)));
    const name = match?.name || aliases[0];
    return `<option value="${type}-name:${encodeURIComponent(name)}" data-genre-name="${esc(name)}">${esc(label)}</option>`;
  }).join('');
}

// Recria os filtros mantendo a escolha atual; se o valor mudou (ex.: nome trocado após carregar a IGDB),
// procura a opção equivalente pelo nome.
export function populateIgdbFilters() {
  const platformSelect = $('#igdb-platform-filter');
  const platformValue = platformSelect.value;
  platformSelect.innerHTML = `<option value="">Todas as plataformas</option>${buildPlatformOptions()}`;
  if (platformValue && [...platformSelect.options].some((option) => option.value === platformValue)) {
    platformSelect.value = platformValue;
  } else if (platformValue.startsWith('platform-name:')) {
    const oldName = normalizeName(decodeURIComponent(platformValue.slice('platform-name:'.length)));
    const matching = [...platformSelect.options].find((option) => {
      const currentName = normalizeName(option.dataset.platformName || option.textContent);
      return currentName === oldName || currentName.startsWith(oldName) || oldName.startsWith(currentName);
    });
    if (matching) platformSelect.value = matching.value;
  }

  const genreSelect = $('#igdb-genre-filter');
  const genreValue = genreSelect.value;
  genreSelect.innerHTML = `<option value="">Todos os gêneros</option>${buildGenreOptions()}`;
  if (genreValue && [...genreSelect.options].some((option) => option.value === genreValue)) {
    genreSelect.value = genreValue;
  } else if (genreValue.includes('-name:')) {
    const oldName = normalizeName(decodeURIComponent(genreValue.slice(genreValue.indexOf(':') + 1)));
    const matching = [...genreSelect.options].find((option) => normalizeName(option.dataset.genreName || '') === oldName);
    if (matching) genreSelect.value = matching.value;
  }
}

function renderIgdbResults() {
  const list = $('#igdb-results');
  if (!results.length) {
    list.innerHTML = '<div class="igdb-no-results">Nenhum jogo encontrado. Confira o nome ou tente outro termo.</div>';
    return;
  }
  list.innerHTML = results.map((game, index) => {
    const src = coverSrc(game, 't_cover_small');
    const image = src
      ? `<img src="${esc(src)}" alt="" loading="lazy">`
      : '<div class="igdb-result-placeholder" aria-hidden="true">✳</div>';
    const year = game.first_release_date ? new Date(game.first_release_date * 1000).getUTCFullYear() : '';
    const platforms = (game.platforms || []).join(', ');
    const details = [year, platforms].filter(Boolean).map(esc).join(' · ') || 'Plataforma não informada';
    const genres = game.genres?.length ? `<small>${esc(game.genres.join(', '))}</small>` : '';
    return `<article class="igdb-result">${image}<div class="igdb-result-copy"><strong>${esc(game.name)}</strong><span>${details}</span>${genres}</div>`
      + `<button type="button" class="igdb-use-button" data-igdb-select="${index}">Usar jogo</button></article>`;
  }).join('');
}

export async function searchIgdb() {
  const query = $('#igdb-search-input').value.trim();
  const status = $('#igdb-search-status');
  if (query.length < 2) {
    status.textContent = 'Digite pelo menos 2 caracteres para pesquisar.';
    $('#igdb-results').innerHTML = '';
    return;
  }
  const sequence = ++searchSequence;
  $('#igdb-search-submit').disabled = true;
  status.textContent = 'Pesquisando no catálogo da IGDB…';
  results = [];
  $('#igdb-results').innerHTML = '';
  try {
    const data = await invokeIgdb({ action: 'search', q: query, platform: $('#igdb-platform-filter').value, genre: $('#igdb-genre-filter').value });
    if (sequence !== searchSequence) return;
    results = Array.isArray(data.games) ? data.games : [];
    status.textContent = results.length ? `${results.length} resultado(s) encontrado(s).` : 'Busca concluída.';
    renderIgdbResults();
  } catch (error) {
    if (sequence !== searchSequence) return;
    const message = databaseError(error);
    status.textContent = message.includes('Failed to fetch') ? 'Não foi possível conectar ao serviço da IGDB.' : message;
    $('#igdb-results').innerHTML = '';
  } finally {
    if (sequence === searchSequence) $('#igdb-search-submit').disabled = false;
  }
}
