// Ícones de plataforma por tipo de aparelho: desenhos próprios em SVG, traço na cor do texto
// (funcionam no tema claro e no escuro). Sempre decorativos: o nome da plataforma fica ao lado.
import { platformType, PLATFORM_TYPES } from './platforms.js';

const dot = (cx, cy, r = 0.9) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;

const SHAPES = {
  // Caixa com entrada de disco.
  console: `<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M6 12h7"/>${dot(17.5, 12, 1.3)}`,
  // Console com cartucho encaixado no topo.
  retro: '<rect x="2.5" y="10.5" width="19" height="9" rx="1.5"/><path d="M7.5 10.5V5h9v5.5"/><path d="M10 7.5h4"/><path d="M6 15h3m6 0h3"/>',
  // Portátil vertical: tela em cima, direcional e botões embaixo.
  portatil: `<rect x="6" y="2.5" width="12" height="19" rx="2"/><rect x="8.5" y="5" width="7" height="6" rx=".5"/><path d="M9.5 14.5v3M8 16h3"/>${dot(15, 15.2)}${dot(13.6, 17.2)}`,
  // Portátil horizontal: tela no meio, controles nas laterais.
  'portatil-horizontal': `<rect x="1.5" y="7" width="21" height="10" rx="5"/><rect x="7.5" y="9" width="9" height="6" rx=".5"/><path d="M4.2 12h2M5.2 11v2"/>${dot(19.2, 11.1, 0.8)}${dot(18.2, 13, 0.8)}`,
  // Duas telas, uma sobre a outra.
  'duas-telas': '<rect x="5" y="2.5" width="14" height="8.5" rx="1.5"/><rect x="5" y="13" width="14" height="8.5" rx="1.5"/><rect x="8" y="4.5" width="8" height="4.5" rx=".5"/><path d="M8.5 17.25h2.5M15 16.5v1.5"/>',
  // Tela com controles destacáveis nas laterais.
  hibrido: `<rect x="6.5" y="6" width="11" height="12" rx="1"/><path d="M6.5 6H5a2.5 2.5 0 0 0-2.5 2.5v7A2.5 2.5 0 0 0 5 18h1.5m11-12H19a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 19 18h-1.5"/>${dot(4.5, 9.5, 0.8)}${dot(19.5, 14.5, 0.8)}`,
  // Monitor.
  pc: '<rect x="2.5" y="3.5" width="19" height="13" rx="1.5"/><path d="M8 20.5h8M12 16.5v4"/>',
  // Celular.
  celular: `<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 5h3"/>${dot(12, 18.5)}`,
  // Controle genérico.
  outro: `<path d="M7 7h10a5 5 0 0 1 4.9 6l-.6 3a3 3 0 0 1-5.1 1.5L14.5 16h-5l-1.7 1.5A3 3 0 0 1 2.7 16l-.6-3A5 5 0 0 1 7 7z"/><path d="M7.5 10.5v3M6 12h3"/>${dot(16, 11)}${dot(18, 13)}`,
};

// SVG do ícone da plataforma. className permite ajustar o tamanho conforme o lugar.
export function platformIcon(platform, className = '') {
  const type = platformType(platform);
  return `<svg class="platform-icon${className ? ` ${className}` : ''}" data-type="${type}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${SHAPES[type]}</svg>`;
}

// Nome do tipo de aparelho, para dicas (title).
export const platformTypeLabel = (platform) => PLATFORM_TYPES[platformType(platform)];
