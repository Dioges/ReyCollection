// Supabase simulado, servido no lugar da biblioteca do CDN nos testes E2E: a interface roda sem banco real.
// Ganchos para os testes:
//   window.MOCK_GAMES (antes de abrir a página): coleção inicial no lugar da padrão;
//   window.MOCK_INVOKE(body): resposta das chamadas à função igdb;
//   window.MOCK_REMOTE_EDIT(fn): simula outro dispositivo gravando no banco;
//   window.MOCK_REMOTE_GAMES(): o que está gravado no banco;
//   window.MOCK_WRITES: número de gravações;
//   window.MOCK_OFFLINE (antes de abrir a página): o banco não responde, como sem internet.
(() => {
  const now = Date.now();
  const g = (id, title, platform, status, extra = {}) => ({ id, title, platform, genre: 'Aventura, RPG', status, rating: 8.5, price: 199.9, date: '2026-01-10', notes: '', wishlist: false, addedAt: now - id.length * 1000, updatedAt: now, cover: id.length, igdbId: null, coverImage: null, ...extra });
  let games = window.MOCK_GAMES || [
    g('a', 'The Legend of Zelda: Tears of the Kingdom', 'Nintendo Switch', 'Jogando'),
    g('bb', 'Elden Ring', 'PlayStation 5', 'Finalizado'),
    g('ccc', 'Super Metroid', 'Super Nintendo Entertainment System', 'Finalizado', { rating: '' }),
    g('dddd', 'Hades', 'PC', 'Pausado'),
    g('eeeee', 'Hollow Knight: Silksong', 'PC', 'Quero jogar', { wishlist: true }),
    g('ffffff', 'Pokémon Red', 'Game Boy', 'Finalizado'),
    g('ggggggg', 'Mario Kart World', 'Nintendo Switch 2', 'Jogando'),
    g('hhhhhhhh', 'Zelda: A Link Between Worlds', 'Nintendo 3DS', 'Finalizado'),
    g('iiiiiiiii', 'Persona 4 Golden', 'PlayStation Vita', 'Pausado', { wishlist: true }),
  ];
  let version = '2026-12-07T10:00:00.000Z';
  window.MOCK_REMOTE_EDIT = (fn) => { games = fn(JSON.parse(JSON.stringify(games))); version = new Date(Date.now() + 1000).toISOString(); };
  window.MOCK_REMOTE_GAMES = () => games;
  const user = { id: 'u1', is_anonymous: false, email: 'teste@exemplo.com', user_metadata: { full_name: 'Pessoa Teste' } };
  const result = (value) => ({ then: (ok, fail) => Promise.resolve(value).then(ok, fail) });
  function builder() {
    let payload = null;
    const b = {
      select: () => b, eq: () => b,
      update: (p) => { payload = p; return b; },
      insert: (p) => { payload = p; return b; },
      maybeSingle: () => result(window.MOCK_OFFLINE
        ? { data: null, error: { message: 'TypeError: Failed to fetch' } }
        : { data: { games, updated_at: version, transferred_at: null }, error: null }),
      then: (ok, fail) => {
        if (payload?.games) { games = payload.games; version = payload.updated_at; }
        window.MOCK_WRITES = (window.MOCK_WRITES || 0) + 1;
        return Promise.resolve({ data: [{ updated_at: version }], error: null }).then(ok, fail);
      },
    };
    return b;
  }
  const defaultInvoke = (body) => ({ error: null, data: body.action === 'search' ? { games: [
    { id: 1, name: 'Hogwarts Legacy', first_release_date: 1675900800, genres: ['Role-playing (RPG)', 'Adventure'], platforms: ['PC (Microsoft Windows)', 'PlayStation 5', 'Nintendo Switch'], coverImage: null, summary: 'Teste' },
  ] } : { platforms: [], genres: [], themes: [] } });
  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: { user } }, error: null }),
        onAuthStateChange: (cb) => { window.MOCK_AUTH_CB = cb; cb('INITIAL_SESSION', { user }); return { data: { subscription: { unsubscribe() {} } } }; },
        signInAnonymously: async () => ({ data: { session: { user } }, error: null }),
        signOut: async () => ({ error: null }),
        linkIdentity: async () => ({ error: null }),
        signInWithOAuth: async () => ({ error: null }),
      },
      from: () => builder(),
      functions: { invoke: async (name, { body }) => (window.MOCK_INVOKE || defaultInvoke)(body) },
    }),
  };
})();
