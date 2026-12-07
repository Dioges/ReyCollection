// Uso sem internet: registra o service worker (sw.js), que guarda os arquivos do app, e mantém no navegador
// uma cópia da última coleção lida ou gravada no banco. Sem conexão, o app abre com essa cópia, só para leitura.
const COPY_KEY = 'rey-collection-offline';

export function saveOfflineCopy(userId, games) {
  try {
    localStorage.setItem(COPY_KEY, JSON.stringify({ userId, games, savedAt: Date.now() }));
  } catch {
    // Sem espaço ou armazenamento bloqueado: o app segue funcionando, só não abre sem internet.
  }
}

// Devolve { userId, games, savedAt } ou null.
export function readOfflineCopy() {
  try {
    const copy = JSON.parse(localStorage.getItem(COPY_KEY) || 'null');
    return copy && Array.isArray(copy.games) ? copy : null;
  } catch {
    return null;
  }
}

export function clearOfflineCopy() {
  try {
    localStorage.removeItem(COPY_KEY);
  } catch {
    // Nada a limpar.
  }
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Service worker não registrado', error));
}
