// Importação do CSV exportado pelo app GameEye ("ge_collection_….csv"). Funções puras, sem DOM nem rede.
// Só entram os itens da categoria "Games"; consoles, controles e acessórios ficam de fora.
// O preço e o estado de conservação do GameEye são ignorados.

const REQUIRED_COLUMNS = ['Platform', 'Category', 'UserRecordType', 'Title'];
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const COUNTRIES = {
  'United States of America': 'EUA', Brazil: 'Brasil', 'United Kingdom': 'Reino Unido', Japan: 'Japão',
  World: 'Mundial', Europe: 'Europa', Canada: 'Canadá', Germany: 'Alemanha', France: 'França', Spain: 'Espanha',
  Italy: 'Itália', Australia: 'Austrália', Korea: 'Coreia do Sul', 'South Korea': 'Coreia do Sul', China: 'China',
  Asia: 'Ásia', Mexico: 'México', Portugal: 'Portugal',
};
// Valores que o GameEye usa para "sem informação".
const EMPTY_VALUES = new Set(['', '?', 'missing field', '-1', '-1.0']);
const clean = (value) => {
  const text = String(value ?? '').trim();
  return EMPTY_VALUES.has(text.toLowerCase()) ? '' : text;
};

// Lê um CSV (RFC 4180): campos entre aspas com vírgulas, aspas duplicadas e quebras de linha dentro.
// Aceita BOM e espaços depois da vírgula antes de um campo entre aspas (o GameEye gera alguns assim).
export function parseCsv(text) {
  const source = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endField = () => { row.push(field); field = ''; };
  const endRow = () => { endField(); if (row.some((value) => value.trim() !== '')) rows.push(row); row = []; };
  while (i < source.length) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (char === '"') quoted = false;
      else field += char;
      i++;
      continue;
    }
    if (char === '"' && field.trim() === '') { field = ''; quoted = true; }
    else if (char === ',') endField();
    else if (char === '\n' || char === '\r') {
      endRow();
      if (char === '\r' && source[i + 1] === '\n') i++;
    } else field += char;
    i++;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

// Converte as linhas em objetos pelo cabeçalho. Devolve null se não for uma exportação do GameEye.
function readGameEyeRows(text) {
  const [header, ...rows] = parseCsv(text);
  const columns = (header || []).map((name) => name.trim());
  if (!REQUIRED_COLUMNS.every((name) => columns.includes(name))) return null;
  return rows.map((values) => Object.fromEntries(columns.map((name, index) => [name, values[index] ?? ''])));
}

export const isGameEyeCsv = (text) => readGameEyeRows(String(text ?? '').slice(0, 2000).split(/\r?\n/)[0]) !== null;

// "22 Nov 2024" → "2024-11-22".
export function gameEyeDate(value) {
  const match = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(clean(value));
  const month = match && MONTHS[match[2].toLowerCase()];
  if (!month) return '';
  const day = Number(match[1]);
  const date = new Date(Date.UTC(Number(match[3]), month - 1, day));
  if (date.getUTCDate() !== day) return '';
  return date.toISOString().slice(0, 10);
}

// Separa a edição que o GameEye põe entre colchetes: "Silent Hill f [Day One Edition]".
export function splitEdition(title) {
  const editions = [];
  const name = String(title ?? '').replace(/\s*\[([^\]]*)\]/g, (_, edition) => {
    if (edition.trim()) editions.push(edition.trim());
    return '';
  }).replace(/\s+/g, ' ').trim();
  return { name: name || String(title ?? '').trim(), edition: editions.join(', ') };
}

// Hash curto e estável (cyrb53) para gerar o mesmo id a cada importação do mesmo arquivo.
function hash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function notesFor(row, edition) {
  const country = clean(row.Country);
  const releaseType = clean(row.ReleaseType);
  const metacritic = Number(clean(row.metacritic));
  return [
    'Importado do GameEye',
    edition && `Edição: ${edition}`,
    country && `Região: ${COUNTRIES[country] || country}`,
    releaseType && releaseType !== 'Official' && `Lançamento: ${releaseType}`,
    metacritic > 0 && `Metacritic ${metacritic}`,
    clean(row.Tags) && `Tags: ${clean(row.Tags)}`,
    clean(row.Notes),
  ].filter(Boolean).join(' · ').slice(0, 500);
}

// Converte o CSV do GameEye em jogos no formato da coleção (ainda passam por normalizeGames depois).
// Devolve null se o texto não for uma exportação do GameEye.
export function gameEyeToGames(text) {
  const rows = readGameEyeRows(text);
  if (!rows) return null;
  const games = [];
  const seen = new Map();
  let notGames = 0;
  let invalid = 0;
  for (const row of rows) {
    if (clean(row.Category).toLowerCase() !== 'games') { notGames++; continue; }
    const { name, edition } = splitEdition(clean(row.Title));
    if (!name) { invalid++; continue; }
    const date = gameEyeDate(row.CreatedAt);
    const stamp = date ? Date.parse(`${date}T12:00:00Z`) : 1;
    // O id depende só dos dados da linha: importar o mesmo arquivo de novo não duplica os jogos. Linhas
    // idênticas (duas cópias iguais) se diferenciam pela ordem.
    const key = [row.Platform, row.Title, row.Country, row.Ownership, row.CreatedAt, row.UserRecordType].map(clean).join('|');
    const occurrence = (seen.get(key) || 0) + 1;
    seen.set(key, occurrence);
    games.push({
      id: `gameeye-${hash(`${key}|${occurrence}`)}`,
      title: name,
      platform: clean(row.Platform),
      genre: clean(row.Genre),
      status: 'Quero jogar',
      rating: '',
      price: 0,
      date,
      notes: notesFor(row, edition),
      wishlist: clean(row.UserRecordType).toLowerCase() === 'wishlist',
      digital: clean(row.Ownership).toLowerCase() === 'digital',
      addedAt: stamp,
      updatedAt: stamp,
    });
  }
  return { games, notGames, invalid };
}
