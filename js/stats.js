// Estatísticas da coleção (painel "Seus números" da visão geral). Funções puras, testáveis no Node.
export const NO_DATE = 'Sem data';

const yearOf = (date) => (date ? date.slice(0, 4) : NO_DATE);

// Agrupa por chave somando valor e contagem. Devolve [{ key, total, count }].
function groupBy(list, keyOf, valueOf = () => 0) {
  const groups = new Map();
  list.forEach((g) => {
    const key = keyOf(g);
    const group = groups.get(key) || { key, total: 0, count: 0 };
    group.total += valueOf(g);
    group.count += 1;
    groups.set(key, group);
  });
  return [...groups.values()];
}

// Anos do mais recente para o mais antigo; "Sem data" por último.
const byYearDesc = (a, b) => (a.key === NO_DATE) - (b.key === NO_DATE) || b.key.localeCompare(a.key);
const price = (g) => Number(g.price) || 0;

// Meses até zerar a fila no ritmo dado (jogos finalizados por ano); null sem ritmo.
export function monthsToClear(queue, finishedPerYear) {
  if (!queue) return 0;
  if (!finishedPerYear) return null;
  return Math.ceil((queue / finishedPerYear) * 12);
}

// "cerca de 1 mês", "cerca de 5 meses", "cerca de 1 ano e 2 meses", "cerca de 3 anos".
export function describeMonths(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const part = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const text = [years && part(years, 'ano', 'anos'), rest && part(rest, 'mês', 'meses')].filter(Boolean).join(' e ');
  return `cerca de ${text}`;
}

// today: data de hoje (YYYY-MM-DD), para o ritmo dos últimos 12 meses.
export function collectionStats(games, today) {
  const owned = games.filter((g) => !g.wishlist);
  const paid = owned.filter((g) => price(g) > 0);
  const finished = owned.filter((g) => g.status === 'Finalizado');
  const rated = owned.filter((g) => g.rating !== '' && g.rating != null);
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const finishedLastYear = finished.filter((g) => g.finishedAt && g.finishedAt > yearAgo && g.finishedAt <= today).length;
  const queue = owned.filter((g) => g.status === 'Quero jogar').length;

  return {
    spendingByYear: groupBy(paid, (g) => yearOf(g.date), price).sort(byYearDesc),
    spendingByPlatform: groupBy(paid, (g) => g.platform, price).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key, 'pt-BR')),
    finishedByYear: groupBy(finished, (g) => yearOf(g.finishedAt)).sort(byYearDesc),
    rating: {
      count: rated.length,
      average: rated.length ? rated.reduce((sum, g) => sum + Number(g.rating), 0) / rated.length : null,
    },
    media: {
      physical: owned.filter((g) => !g.digital).length,
      digital: owned.filter((g) => g.digital).length,
    },
    backlog: {
      queue,
      paused: owned.filter((g) => g.status === 'Pausado').length,
      finishedLastYear,
      months: monthsToClear(queue, finishedLastYear),
    },
  };
}
