// Supabase simulado, servido no lugar da biblioteca do CDN nos testes E2E: a interface roda sem banco real.
// Ganchos para os testes:
//   window.MOCK_GAMES (antes de abrir a página): coleção inicial no lugar da padrão;
//   window.MOCK_INVOKE(body): resposta das chamadas à função igdb;
//   window.MOCK_REMOTE_EDIT(fn): simula outro dispositivo gravando no banco;
//   window.MOCK_REMOTE_GAMES(): o que está gravado no banco;
//   window.MOCK_WRITES: número de gravações;
//   window.MOCK_OFFLINE (antes de abrir a página): o banco não responde, como sem internet;
//   window.MOCK_USER (antes de abrir a página): 'none' = primeira visita, sem sessão; 'anonymous' = sessão anônima;
//   window.MOCK_NO_ROW (antes de abrir a página): a pessoa ainda não tem coleção gravada no banco;
//   window.MOCK_SAVE_ERROR: as próximas gravações da coleção falham com esta mensagem;
//   window.MOCK_CLIENT_OPTIONS, window.MOCK_AUTH_CALLS, window.MOCK_TRANSFERRED: o que o app pediu ao Supabase.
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
  let hasRow = !window.MOCK_NO_ROW;
  if (!hasRow) games = [];
  let transferredAt = null;
  let version = '2026-12-07T10:00:00.000Z';
  window.MOCK_REMOTE_EDIT = (fn) => { games = fn(JSON.parse(JSON.stringify(games))); version = new Date(Date.now() + 1000).toISOString(); };
  window.MOCK_REMOTE_GAMES = () => games;
  const account = { id: 'u1', is_anonymous: false, email: 'teste@exemplo.com', user_metadata: { full_name: 'Pessoa Teste' } };
  const anonymous = { id: 'anon1', is_anonymous: true, user_metadata: {} };
  let session = window.MOCK_USER === 'none' ? null : { user: window.MOCK_USER === 'anonymous' ? anonymous : account };
  window.MOCK_AUTH_CALLS = [];
  const authCall = (method, { provider, options } = {}) => {
    window.MOCK_AUTH_CALLS.push({ method, provider, redirectTo: options?.redirectTo });
    return { error: null };
  };
  const result = (value) => ({ then: (ok, fail) => Promise.resolve(value).then(ok, fail) });
  function builder() {
    let payload = null;
    const b = {
      select: () => b, eq: () => b,
      update: (p) => { payload = p; return b; },
      insert: (p) => { payload = p; return b; },
      maybeSingle: () => result(window.MOCK_OFFLINE
        ? { data: null, error: { message: 'TypeError: Failed to fetch' } }
        : { data: hasRow ? { games, updated_at: version, transferred_at: transferredAt } : null, error: null }),
      then: (ok, fail) => {
        if (payload?.games && window.MOCK_SAVE_ERROR) {
          return Promise.resolve({ data: null, error: { message: window.MOCK_SAVE_ERROR } }).then(ok, fail);
        }
        if (payload?.games) { games = payload.games; version = payload.updated_at; hasRow = true; }
        if (payload && 'transferred_at' in payload) { transferredAt = payload.transferred_at; window.MOCK_TRANSFERRED = transferredAt; }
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
    createClient: (url, key, options) => {
      window.MOCK_CLIENT_OPTIONS = options;
      return {
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        onAuthStateChange: (cb) => { window.MOCK_AUTH_CB = cb; cb('INITIAL_SESSION', session); return { data: { subscription: { unsubscribe() {} } } }; },
        signInAnonymously: async () => {
          authCall('signInAnonymously');
          session = { user: anonymous };
          return { data: { session }, error: null };
        },
        signOut: async () => ({ error: null }),
        linkIdentity: async (params) => authCall('linkIdentity', params),
        signInWithOAuth: async (params) => authCall('signInWithOAuth', params),
      },
      from: () => builder(),
      functions: { invoke: async (name, { body }) => (window.MOCK_INVOKE || defaultInvoke)(body) },
      };
    },
  };
})();
