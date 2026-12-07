// Estado compartilhado da interface. Os módulos leem e alteram este objeto
// (uma variável exportada não pode ser reatribuída por quem a importa).
export const VIEWS = ['inicio', 'colecao', 'wishlist'];

export const state = {
  games: [],
  activeView: 'inicio',
  activePlatform: '',
  listView: false,
};
