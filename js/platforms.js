// Plataformas: consoles por geração, nomes usados no app e tipo de aparelho (para os ícones).
// Funções puras, sem DOM nem rede, para poderem ser testadas no Node.

// Consoles por geração; cada item lista os nomes aceitos. O primeiro é o nome usado no app (formulário e
// coleção) e o exibido no filtro da pesquisa quando a IGDB não tem a plataforma.
export const PLATFORM_GROUPS = [
  ['3ª geração · 8 bits', [['Nintendo Entertainment System', 'Nintendo Entertainment System (NES)', 'NES', 'Famicom'], ['Sega Master System'], ['Atari 7800'], ['Atari XEGS'], ['Amstrad GX4000']]],
  ['4ª geração · 16 bits', [['Super Nintendo Entertainment System', 'Super Nintendo', 'SNES'], ['Mega Drive/Genesis', 'Sega Mega Drive/Genesis', 'Sega Mega Drive', 'Genesis'], ['TurboGrafx-16/PC Engine', 'TurboGrafx-16', 'PC Engine'], ['Neo Geo', 'Neo Geo AES'], ['Neo Geo CD'], ['Sega CD', 'Mega-CD'], ['Game Boy'], ['Sega Game Gear', 'Game Gear'], ['Atari Lynx']]],
  ['5ª geração · 32/64 bits', [['PlayStation'], ['Nintendo 64', 'N64'], ['Sega Saturn'], ['3DO Interactive Multiplayer', '3DO'], ['Atari Jaguar'], ['Philips CD-i', 'CD-i'], ['Game Boy Color'], ['Virtual Boy'], ['Neo Geo Pocket Color', 'Neo Geo Pocket'], ['WonderSwan Color', 'WonderSwan']]],
  ['6ª geração', [['PlayStation 2', 'PS2'], ['Xbox'], ['Nintendo GameCube', 'GameCube'], ['Dreamcast'], ['Game Boy Advance', 'GBA'], ['N-Gage']]],
  ['7ª geração', [['PlayStation 3', 'PS3'], ['Xbox 360'], ['Wii'], ['Nintendo DS', 'DS'], ['PlayStation Portable', 'PSP']]],
  ['8ª geração', [['PlayStation 4', 'PS4'], ['Xbox One'], ['Wii U'], ['Nintendo 3DS', '3DS'], ['PlayStation Vita', 'PS Vita'], ['Nintendo Switch', 'Switch']]],
  ['9ª geração', [['PlayStation 5', 'PS5'], ['Xbox Series X|S', 'Xbox Series X/S'], ['Nintendo Switch 2', 'Switch 2']]],
];
export const GENERATION_LABELS = PLATFORM_GROUPS.map(([label]) => label);
export const FIRST_GENERATION = 3;

// Nomes da IGDB tratados como "PC". Compara o nome inteiro: um trecho solto confundia "PC Engine" com "PC".
const PC_PATTERN = /^(pc( \(microsoft windows\))?|windows|steam ?os)$/i;
// Plataformas do formulário fora da lista de consoles.
const OTHER_PLATFORMS = ['PC', 'Outro'];

// Compara nomes ignorando acentos, caixa e pontuação.
export const normalizeName = (value) => String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g, '');

// Nome usado no app para uma plataforma vinda da IGDB: o primeiro nome da lista de consoles
// (ex.: "Sega Mega Drive/Genesis" vira "Mega Drive/Genesis"), "PC" para Windows, ou o próprio nome.
export function canonicalPlatform(name) {
  const text = String(name ?? '').trim();
  if (PC_PATTERN.test(text)) return 'PC';
  // Outros apps põem o fabricante na frente ("Sony PlayStation 5", "Microsoft Xbox 360"): se o nome inteiro
  // não for reconhecido, tenta sem ele.
  return findSystem(text) || findSystem(text.replace(MANUFACTURER_PREFIX, '')) || text;
}

const MANUFACTURER_PREFIX = /^(sony|microsoft|nintendo|sega|nec|snk|atari|bandai|panasonic)\s+/i;

function findSystem(name) {
  const key = normalizeName(name);
  if (!key) return '';
  for (const [, systems] of PLATFORM_GROUPS) {
    const aliases = systems.find((names) => names.some((alias) => normalizeName(alias) === key));
    if (aliases) return aliases[0];
  }
  return '';
}

// Plataformas do formulário por grupo: consoles da geração mais nova para a mais antiga, depois PC e Outro.
export function formPlatformGroups() {
  return [
    ...PLATFORM_GROUPS.map(([label, systems]) => [label, systems.map(([name]) => name)]).reverse(),
    ['Outras', OTHER_PLATFORMS],
  ];
}

// Plataforma de um jogo da IGDB no formulário. Devolve as plataformas do jogo (sem repetir) e a escolhida:
// a do filtro da pesquisa, se o jogo a tiver; a única, se só houver uma; senão '' para a pessoa escolher.
// Antes valia a primeira da lista, e um jogo de Switch e Switch 2 virava sempre Switch.
export function platformChoice(names = [], preferred = '') {
  const options = [...new Set(names.filter(Boolean).map(canonicalPlatform).filter(Boolean))];
  const wanted = preferred ? canonicalPlatform(preferred) : '';
  if (wanted && options.includes(wanted)) return { value: wanted, options };
  return { value: options.length === 1 ? options[0] : '', options };
}

// Tipos de aparelho, usados para escolher o ícone da plataforma.
export const PLATFORM_TYPES = {
  console: 'Console de mesa',
  retro: 'Console de cartucho',
  portatil: 'Portátil',
  'portatil-horizontal': 'Portátil horizontal',
  'duas-telas': 'Portátil de duas telas',
  hibrido: 'Console híbrido',
  pc: 'Computador',
  celular: 'Celular',
  outro: 'Outra plataforma',
};

// Portáteis e híbridos; os demais consoles da lista são de mesa (de cartucho até a 4ª geração).
const DEVICE_TYPES = {
  'Game Boy': 'portatil', 'Game Boy Color': 'portatil', 'Neo Geo Pocket Color': 'portatil', 'WonderSwan Color': 'portatil',
  'Sega Game Gear': 'portatil-horizontal', 'Atari Lynx': 'portatil-horizontal', 'Game Boy Advance': 'portatil-horizontal',
  'N-Gage': 'portatil-horizontal', 'PlayStation Portable': 'portatil-horizontal', 'PlayStation Vita': 'portatil-horizontal',
  'Nintendo DS': 'duas-telas', 'Nintendo 3DS': 'duas-telas',
  'Nintendo Switch': 'hibrido', 'Nintendo Switch 2': 'hibrido',
};

// Tipo de aparelho de uma plataforma gravada (nome da lista, nome antigo da IGDB ou texto livre).
export function platformType(platform) {
  const name = canonicalPlatform(platform);
  if (name === 'PC' || /^(mac|macos|linux|dos)\b/i.test(name)) return 'pc';
  if (/^(ios|android|ipad|iphone)\b/i.test(name)) return 'celular';
  if (DEVICE_TYPES[name]) return DEVICE_TYPES[name];
  const generation = PLATFORM_GROUPS.findIndex(([, systems]) => systems.some(([first]) => first === name));
  if (generation < 0) return 'outro';
  return generation + FIRST_GENERATION <= 4 ? 'retro' : 'console';
}

// Família da plataforma, para a cor da faixa no topo do cartão (como a lombada das caixas de jogo).
// Devolve 'nintendo', 'playstation', 'xbox', 'sega', 'pc' ou 'outro'.
export function platformFamily(platform) {
  const name = canonicalPlatform(platform);
  if (platformType(name) === 'pc') return 'pc';
  const key = normalizeName(name);
  if (/playstation|^psp|^psvita/.test(key)) return 'playstation';
  if (/xbox/.test(key)) return 'xbox';
  if (/nintendo|switch|gameboy|^wii|famicom|^nes$|^snes$|^n64$|virtualboy|gamecube|^3?ds$/.test(key)) return 'nintendo';
  if (/sega|megadrive|genesis|mastersystem|saturn|dreamcast|gamegear|megacd/.test(key)) return 'sega';
  return 'outro';
}
