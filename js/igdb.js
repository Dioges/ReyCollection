// Pesquisa na IGDB. Toda consulta passa pela Edge Function "igdb" do Supabase (local e publicado);
// os secrets da Twitch ficam só lá.
import { databaseError, getDatabaseClient } from './db.js';
import { $, esc } from './dom.js';
import { isImageId } from './model.js';

// Consoles por geração; cada item lista os nomes aceitos (o primeiro é o exibido se a IGDB não o tiver).
const PLATFORM_GROUPS = [
  ['3ª geração · 8 bits', [['Nintendo Entertainment System', 'Nintendo Entertainment System (NES)', 'NES', 'Famicom'], ['Sega Master System'], ['Atari 7800'], ['Atari XEGS'], ['Amstrad GX4000']]],
  ['4ª geração · 16 bits', [['Super Nintendo Entertainment System', 'Super Nintendo', 'SNES'], ['Mega Drive/Genesis', 'Sega Mega Drive/Genesis', 'Sega Mega Drive', 'Genesis'], ['TurboGrafx-16/PC Engine', 'TurboGrafx-16', 'PC Engine'], ['Neo Geo', 'Neo Geo AES'], ['Neo Geo CD'], ['Sega CD', 'Mega-CD'], ['Game Boy'], ['Sega Game Gear', 'Game Gear'], ['Atari Lynx']]],
  ['5ª geração · 32/64 bits', [['PlayStation'], ['Nintendo 64', 'N64'], ['Sega Saturn'], ['3DO Interactive Multiplayer', '3DO'], ['Atari Jaguar'], ['Philips CD-i', 'CD-i'], ['Game Boy Color'], ['Virtual Boy'], ['Neo Geo Pocket Color', 'Neo Geo Pocket'], ['WonderSwan Color', 'WonderSwan']]],
  ['6ª geração', [['PlayStation 2', 'PS2'], ['Xbox'], ['Nintendo GameCube', 'GameCube'], ['Dreamcast'], ['Game Boy Advance', 'GBA'], ['N-Gage']]],
  ['7ª geração', [['PlayStation 3', 'PS3'], ['Xbox 360'], ['Wii'], ['Nintendo DS', 'DS'], ['PlayStation Portable', 'PSP']]],
  ['8ª geração', [['PlayStation 4', 'PS4'], ['Xbox One'], ['Wii U'], ['Nintendo 3DS', '3DS'], ['PlayStation Vita', 'PS Vita'], ['Nintendo Switch', 'Switch']]],
  ['9ª geração', [['PlayStation 5', 'PS5'], ['Xbox Series X|S', 'Xbox Series X/S'], ['Nintendo Switch 2', 'Switch 2']]],
];
const GENERATION_LABELS = PLATFORM_GROUPS.map(([label]) => label);
const FIRST_GENERATION = 3;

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

// Apelidos da IGDB convertidos para as plataformas do formulário. Os padrões comparam o nome inteiro:
// um trecho solto confundia "PC Engine" com "PC" e "Nintendo Switch 2" com "Nintendo Switch".
const PLATFORM_ALIASES = [
  [/^(playstation 5|ps5)$/i, 'PlayStation 5'], [/^(playstation 4|ps4)$/i, 'PlayStation 4'], [/^(playstation 3|ps3)$/i, 'PlayStation 3'],
  [/^xbox series( x\|s| x\/s)?$/i, 'Xbox Series X|S'], [/^xbox one$/i, 'Xbox One'], [/^xbox 360$/i, 'Xbox 360'],
  [/^nintendo switch$/i, 'Nintendo Switch'], [/^(pc( \(microsoft windows\))?|windows|steam ?os)$/i, 'PC'],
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

// Compara nomes ignorando acentos, caixa e pontuação.
const normalizeName = (value) => String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g, '');

// Converte as plataformas de um jogo da IGDB na plataforma do formulário. Se a pessoa filtrou a
// pesquisa por uma plataforma que o jogo tem, ela é a escolhida; senão vale a primeira da lista.
export function normalizedPlatform(names = [], preferred = '') {
  const wanted = preferred ? normalizeName(preferred) : '';
  const preferredName = wanted && names.find((name) => normalizeName(name) === wanted);
  for (const name of preferredName ? [preferredName] : names) {
    for (const [pattern, value] of PLATFORM_ALIASES) if (pattern.test(name)) return value;
    if (name) return name;
  }
  return 'Outro';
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
  try {
    const payload = await error.context?.json?.();
    if (payload?.error) message = payload.error;
    else if (payload?.message) message = status === 401 ? 'Sessão inválida ou expirada. Recarregue a página e tente novamente.' : payload.message;
    console.error('IGDB Edge Function', status, payload);
  } catch {
    if (status) message = `O serviço da IGDB respondeu com erro (HTTP ${status}).`;
  }
  throw new Error(message);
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
    const image = isImageId(game.coverImage)
      ? `<img src="https://images.igdb.com/igdb/image/upload/t_cover_small/${game.coverImage}.jpg" alt="" loading="lazy">`
      : '<div class="igdb-result-placeholder" aria-hidden="true">✳</div>';
    const year = game.first_release_date ? new Date(game.first_release_date * 1000).getUTCFullYear() : '';
    const platforms = (game.platforms || []).slice(0, 3).join(', ');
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
