// Formatação de textos, datas e valores. Funções puras.

// Data de hoje no fuso local (toISOString usa UTC e adianta o dia após as 21h no Brasil).
export function todayLocal(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function money(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
}

// Remove acentos e troca espaços por hífen (usado em nomes de classe CSS, ex.: status-Quero-jogar).
export function slug(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-');
}

// Até três palavras do título, sem pontuação, para a capa gerada.
export function shortTitle(title) {
  const words = title.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/);
  return (words.length > 2 ? words.slice(0, 3) : words).join(' ');
}

// Junta nomes com ", " sem passar de max caracteres e sem cortar um nome pela metade.
export function joinWithinLimit(names, max) {
  let text = '';
  for (const name of names) {
    const next = text ? `${text}, ${name}` : name;
    if (next.length > max) break;
    text = next;
  }
  return text;
}
