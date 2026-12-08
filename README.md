# Rey Collection

Aplicação web para organizar uma coleção pessoal de jogos. A interface é estática e é publicada no Vercel. Os jogos são gravados no Supabase; o navegador guarda só uma cópia para consulta sem internet.

## Recursos

- Painel com total de jogos, finalizados, em andamento, valor investido e distribuição por plataforma.
- **Seus números**, na visão geral: gastos por ano e por plataforma, jogos finalizados por ano, média das notas, físicos × digitais e quanto falta para acabar a fila "Quero jogar" no ritmo dos últimos 12 meses. Os finalizados por ano usam o campo **Finalizado em**, que aparece no formulário quando o status é Finalizado (vem com a data de hoje); jogos finalizados antes dele existir contam como "Sem data" até a data ser preenchida.
- Cadastro e edição de título, plataforma, mídia (física ou digital), gênero, status, nota, preço, data e observações, com aviso ao cadastrar um jogo que parece repetido. Um clique no jogo abre a edição, onde também dá para excluí-lo.
- Pesquisa de jogos na IGDB, com filtros por plataforma e gênero.
- Capas da IGDB: busca no formulário do jogo, só pelo nome e com opções de todas as plataformas (com **Buscar de novo** para tentar outro nome sem mudar o título) ou em lote para todos os jogos sem capa (**Buscar capas**, na janela do perfil). Na busca em lote, a capa só é aplicada sozinha quando o jogo aparece na plataforma dele; os jogos sem resultado claro ficam numa lista para escolher (a capa é escolhida ali mesmo, entre opções buscadas só pelo nome, de todas as plataformas), guardada no navegador; eles não são pesquisados de novo até o título ou a plataforma mudar, ou até você pedir (**Pesquisar estes jogos de novo**). A busca de capas inclui edições e remasters que a IGDB cadastra como versão de outro jogo; trocar a capa de um jogo já vinculado à IGDB não troca o vínculo. Títulos parecidos também valem quando não há um igual: algarismos romanos ou arábicos, "&" ou "and" e o nome da série encurtado antes do subtítulo. Os jogos aparecem como caixas, com a faixa da plataforma em cima.
- Lista de desejos com o botão **Comprei!**, que registra a data e o valor da compra e leva o jogo para a coleção. Jogos que você já tem não voltam para a lista de desejos.
- Filtros da coleção (plataforma, gênero, status e mídia física ou digital), modo escuro e layout adaptável a celular.
- Troca de plataforma em lote: o botão ☑ da coleção liga a seleção; marque os jogos (ou **Selecionar todos**, que respeita os filtros), escolha a nova plataforma e clique em **Trocar plataforma**. O aviso oferece **Desfazer**. Ajuda a juntar nomes que vieram diferentes de uma importação.
- Backup em JSON para exportar a coleção e importá-la, mesclando com a atual ou substituindo-a.
- Importação do CSV exportado pelo app GameEye (veja abaixo).
- Banco Postgres no Supabase, com isolamento das coleções por sessão e políticas RLS.
- Login por Google ou Apple para acessar a mesma coleção em outros dispositivos.
- Instalável como app (PWA) no celular e no computador. Sem internet, abre com a última cópia da coleção salva no navegador, só para leitura; alterações voltam a ser possíveis quando a conexão volta.

## Configurar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com/dashboard).
2. No SQL Editor do projeto, execute o conteúdo de `supabase/schema.sql` para criar as tabelas, as políticas de segurança e o limite de pesquisas na IGDB. O arquivo pode ser executado de novo sem perder dados; faça isso sempre que ele mudar.
3. Em **Authentication > Sign In / Providers**, habilite **Allow anonymous sign-ins** e configure os provedores Google e/ou Apple. A aplicação usa uma sessão anônima até a pessoa vincular uma conta.
4. Em **Project Settings > API**, copie a URL do projeto e a chave **publishable** (ou a chave legada `anon`). Preencha esses valores em `supabase-config.js`.
5. Em **Authentication > URL Configuration**, defina o endereço do site no Vercel (o domínio de produção, ex.: `https://SEU-PROJETO.vercel.app/`) como **Site URL** e adicione-o à lista de redirecionamentos permitidos. Adicione também `http://127.0.0.1:3000/` para desenvolvimento local. Para testar login em deploys de pré-visualização, inclua o padrão dos endereços de preview do Vercel na mesma lista.
6. Ative o vínculo manual de identidades em **Authentication > Settings** para que uma coleção anônima possa ser associada a uma conta Google ou Apple.
7. Depois do `schema.sql`, execute `supabase/cleanup-anonymous.sql` para agendar a limpeza diária de sessões anônimas abandonadas: as que não têm jogos e as que levaram os jogos para uma conta existente há mais de 30 dias. Sessões anônimas com jogos próprios nunca são apagadas.
8. Em **Authentication > Rate Limits**, confira o limite de logins anônimos por IP: cada visita nova cria uma sessão anônima.

A chave publishable/anon pode ficar no código do site. Nunca coloque uma chave `service_role` nesse arquivo. O acesso aos jogos é restringido pelas políticas RLS da tabela.

Cada navegador recebe uma sessão anônima persistida. Use **Salvar coleção** no menu lateral para vincular essa coleção ao Google ou à Apple e recuperá-la em outros dispositivos. Se já possuir uma conta, use a opção de entrar: os jogos locais e os da conta serão combinados por identificador.

Com uma conta conectada, a mesma janela mostra a conta e o botão **Sair da conta**. Sair encerra a sessão apenas naquele dispositivo e recarrega a página, que começa uma sessão anônima nova com a coleção vazia; a coleção continua salva na conta. Sessões anônimas não têm a opção de sair, porque a coleção ficaria inacessível.

Para configurar o Google, crie um cliente OAuth do tipo Web no Google Auth Platform e cadastre o ID e o segredo do cliente em **Authentication > Sign In / Providers > Google** no Supabase. Use `https://ckdionqrxycnxobbshmj.supabase.co/auth/v1/callback` como URI de redirecionamento autorizado no Google. Para a Apple, configure o provedor em **Authentication > Sign In / Providers > Apple** com um Services ID, Team ID, Key ID e a chave privada `.p8` da conta Apple Developer; use o mesmo callback como Return URL do Services ID. O segredo OAuth da Apple precisa ser renovado a cada seis meses; mantenha um lembrete para essa rotação.

## Publicar no Vercel

O site é estático: não há etapa de build. Importe o repositório no [Vercel](https://vercel.com/new); o `vercel.json` já define como publicar. Cada push na branch de produção publica o site; as outras branches geram endereços de pré-visualização.

- `vercel.json` define os cabeçalhos de segurança (CSP, `X-Frame-Options` etc.). A CSP libera só o projeto Supabase deste app; se trocar de projeto, atualize o endereço em `connect-src`.
- A lista `builds` do `vercel.json` define o que é publicado: só `index.html`, `styles.css`, `favicon.svg`, `supabase-config.js`, `js/*.js`, `fonts/*.woff2`, `sw.js`, `manifest.webmanifest` e `icons/*.png`. Um arquivo novo que o navegador precise carregar (imagem, ícone, outro CSS) deve ser incluído lá, ou o site receberá 404. Com `builds`, o Vercel ignora o Framework Preset e os comandos de build do painel do projeto; sem ele, o projeto (configurado como servidor Node) procura um arquivo de servidor e o deploy falha.
- **Fontes:** DM Sans e Manrope ficam em `fonts/` (arquivos variáveis WOFF2, só os alfabetos latinos, licença SIL Open Font License) e são servidas pelo próprio site, com cache longo. Nada é carregado do Google Fonts, e a CSP só aceita fontes do próprio domínio. Se trocar um arquivo de fonte, mude também o nome dele, porque o navegador guarda as fontes por um ano.
- **Uso sem internet:** `sw.js` é o service worker. Ele guarda os arquivos do app (lista `SHELL`) e busca sempre a versão nova quando há rede. Também guarda as últimas 1.000 capas da IGDB vistas, para aparecerem sem internet; por isso a CSP libera `images.igdb.com` em `connect-src`. A grade carrega a capa de 264 px ou a de 528 px conforme a tela (`srcset`). Ao criar um arquivo que o app carrega (módulo, fonte, ícone), inclua-o em `SHELL`; um teste confere os módulos de `js/`. O banco, a IGDB e as capas não passam pelo cache. Os ícones ficam em `icons/`: 192 e 512 px, uma versão *maskable* e uma monocromática (ícones temáticos) para Android e o `apple-touch-icon`. O fundo é escuro com o R amarelo, para o ícone continuar visível quando o sistema escurece os ícones no modo noturno.
- Não execute `server.mjs` no Vercel; ele serve só para desenvolvimento local. Ele envia os mesmos cabeçalhos de segurança do `vercel.json` (CSP etc.), para um bloqueio da CSP aparecer também no ambiente local e nos testes.
- **Analytics:** o site carrega o Vercel Web Analytics, que conta visitas sem cookies. Para os dados aparecerem, ative em **Vercel → projeto → Analytics → Enable**. Até lá, o script responde 404 e nada é contado; o site funciona normalmente. No servidor local o script não é carregado.

Na primeira abertura, se a sessão ainda não tiver uma coleção, os dados antigos em `rey-collection-v1` serão migrados para o Supabase. Depois da gravação confirmada, essa cópia antiga é removida do navegador. Se os dados antigos estiverem associados a outro endereço/site (como o antigo GitHub Pages), exporte um backup no site antigo e importe-o no novo.

## Importar do GameEye

No GameEye, exporte a coleção em CSV (arquivo `ge_collection_….csv`). Na Rey Collection, abra o perfil (canto inferior da barra lateral), use **Importar coleção** e escolha o arquivo. O app reconhece o formato pelo cabeçalho.

- Entram só os jogos. Consoles, controles e acessórios são ignorados, e a mensagem final diz quantos.
- Os jogos da lista "Wishlist" vão para a lista de desejos, e os marcados como "Digital" ficam com a opção de mídia digital.
- A edição entre colchetes sai do título e vai para as observações, junto com a região e a nota do Metacritic. Exemplo: "Silent Hill f [Day One Edition]" vira "Silent Hill f", com "Edição: Day One Edition" nas observações.
- A data é a data em que o jogo foi cadastrado no GameEye. O status fica "Quero jogar", e o preço e o estado de conservação não são importados.
- Importar o mesmo arquivo de novo não duplica os jogos nem desfaz as edições feitas depois. Ao mesclar, os jogos que você já cadastrou à mão, com o mesmo título, plataforma e mídia, são pulados.
- As capas não vêm do GameEye: os jogos importados usam a capa colorida gerada.

## Habilitar pesquisa IGDB

A pesquisa IGDB, tanto no site publicado quanto no desenvolvimento local, usa a Edge Function incluída em `supabase/functions/igdb`:

1. Crie uma aplicação **Confidential** no [Twitch Developer Console](https://dev.twitch.tv/console/apps) e obtenha o Client ID e o Client Secret.
2. Cadastre `TWITCH_CLIENT_ID` e `TWITCH_CLIENT_SECRET` como secrets do projeto Supabase. Não os coloque no GitHub nem em `supabase-config.js`.
3. Instale e autentique o [Supabase CLI](https://supabase.com/docs/guides/cli) e associe o diretório ao projeto com `supabase link --project-ref SEU_PROJECT_REF`.
4. Publique a função com `supabase functions deploy igdb`.
5. Opcional: para ter o TheGamesDB como fonte reserva, peça uma chave gratuita no site do [TheGamesDB](https://thegamesdb.net) e cadastre-a no secret `TGDB_API_KEY` (`supabase secrets set TGDB_API_KEY=...` ou no painel, em Edge Functions → Secrets). `TGDB_DAILY_CAP` muda quantas consultas por dia a função pode fazer nele (padrão: 30).
6. Opcional: para o botão **Mais opções na SteamGridDB** (na escolha de capa), gere uma chave em [steamgriddb.com](https://www.steamgriddb.com), em Preferences → API, e cadastre-a no secret `STEAMGRIDDB_API_KEY`. `SGDB_DAILY_CAP` muda quantas consultas por dia (padrão: 200).

A aplicação chama essa função para buscar jogos e carregar as opções de filtros. O segredo da Twitch fica no ambiente da função.

Para proteger a cota da IGDB, cada usuário pode fazer até 20 pesquisas por minuto e 2.000 por dia. A busca de capas em lote faz no máximo 19 pesquisas por minuto. No limite por minuto, espera o minuto acabar e continua; no limite diário, para na hora e diz a partir de quando dá para continuar (**Continuar a busca**). Quem informa qual limite foi atingido é a função `igdb_search_limit` de `schema.sql`; sem ela, a busca trata todo limite como o por minuto. Uma falha passageira da IGDB num jogo não interrompe o lote: o jogo é tentado de novo uma vez e, se falhar, vai para a lista para escolher e é pesquisado de novo na próxima busca (três falhas seguidas param a busca). A busca começa pelos jogos já vinculados à IGDB (cadastrados pela pesquisa): as capas deles vêm pelo id, numa só consulta que conta como uma pesquisa (ação `covers` da função `igdb`; com a função antiga, eles seguem pela pesquisa por título). Os demais são pesquisados pelo título e pela plataforma e, se nada com capa aparecer, de novo sem a plataforma. Quando a IGDB tem mais de um jogo com o mesmo nome e capas diferentes (ex.: um original e o remake), a capa não é aplicada sozinha: o jogo vai para a lista para escolher. O controle fica na função `igdb_consume_search` de `schema.sql`, por isso execute o `schema.sql` antes de publicar a função; sem ele, a pesquisa responde com erro. Pesquisas, capas e listas de filtros já consultadas ficam num cache no banco (tabela `search_cache` de `schema.sql`, módulo `supabase/functions/igdb/cache.ts`), compartilhado por todos os usuários: o que vem do cache não consulta a IGDB e não conta no limite. Pesquisas valem por 7 dias, capas por 30 e "jogo sem capa" por 3 (depois a IGDB é consultada de novo). A tabela não tem políticas de acesso: só a função lê e grava, com a chave secreta do projeto que o Supabase entrega a ela (`SUPABASE_SECRET_KEYS` ou, em projetos antigos, `SUPABASE_SERVICE_ROLE_KEY`); sem a tabela ou a chave, a função funciona sem cache. Para mudar os limites, altere os números na função SQL e a mensagem em `supabase/functions/igdb/index.ts`.

### Fontes de jogos

A função consulta mais de uma fonte de jogos, para não depender só da IGDB: a IGDB é a principal e o TheGamesDB, a reserva. O TheGamesDB responde quando a IGDB está fora do ar ou bloqueada e, nas pesquisas para achar capas (`covers: true`, usadas pela escolha de capa e pela busca em lote), também quando a IGDB só acha jogos sem capa. Ele não filtra por gênero e só filtra pela plataforma quando ela vem pelo nome (`platform-name:`). As capas dele (`cdn.thegamesdb.net`, liberado no `img-src` da CSP) não passam pelo service worker, porque o servidor delas não libera CORS.

A SteamGridDB não entra na pesquisa: ela só acrescenta capas feitas pela comunidade quando a pessoa clica em **Mais opções na SteamGridDB** no formulário (ação `coverOptions`, que conta uma pesquisa no limite e fica no cache por 7 dias). Os [termos de uso](https://www.steamgriddb.com/terms) dela pedem uso pessoal e não comercial e proíbem "uso automatizado"; por isso a busca de capas em lote nunca a chama, e cada opção mostra quem fez a imagem. As capas dela (`cdn2.steamgriddb.com`) também ficam fora do service worker, pelo mesmo motivo do TheGamesDB.

| Arquivo | Papel |
| --- | --- |
| `index.ts` | Recebe as ações do app (`filters`, `search`, `covers`), responde pelo cache quando pode e confere a cota do usuário. |
| `orchestrator.ts` | Tenta as fontes em ordem até uma responder (*fallback*): pula as desligadas pelo disjuntor ou sem cota no dia, e uma fonte sem resultado passa a vez para a próxima. |
| `health.ts` | Disjuntor no banco (tabela `provider_state` e funções `provider_acquire`/`provider_report` de `schema.sql`): três falhas seguidas desligam a fonte por 5 minutos, e um "limite atingido" da própria fonte a desliga pelo tempo que ela pedir. Se o banco falhar, a fonte é liberada. |
| `providers/types.ts` | O formato comum que toda fonte devolve e os tipos de erro. |
| `providers/igdb.ts` | Adaptador da IGDB. Uma fonte nova é um arquivo novo aqui, incluído na lista `providers` de `index.ts`. |
| `providers/sgdb.ts` | Adaptador da SteamGridDB (secret `STEAMGRIDDB_API_KEY`, no cabeçalho `Authorization`): só `coverOptions`, com as capas verticais e estáticas dos dois primeiros jogos encontrados pelo nome, sem as marcadas como adultas, de humor ou com risco de epilepsia. |
| `providers/tgdb.ts` | Adaptador do TheGamesDB (secret `TGDB_API_KEY`): pesquisa pelo nome e devolve a capa da caixa em `coverUrl`. Um 403 (chave recusada ou cota do mês esgotada) desliga a fonte por uma hora. |

O app guarda, além da capa da IGDB (`coverImage`), os campos opcionais `coverUrl` e `coverSource` (capa de outra fonte, só `https`) e `sources` (ids do jogo nas outras fontes). Um resultado de outra fonte nunca preenche `igdbId`: o id dele vai para `sources` (ex.: `{ "tgdb": 53 }`), pela função `coverFields` de `js/model.js`. Testes da função: `deno test --no-lock --node-modules-dir=none supabase/functions/igdb/`.

## Desenvolvimento local

É necessário Node.js 18 ou superior. Configure o projeto Supabase em `supabase-config.js` e execute:

```sh
npm start
```

Abra `http://127.0.0.1:3000`. O `server.mjs` apenas serve os arquivos estáticos; a pesquisa IGDB usa a mesma Edge Function e a persistência usa o mesmo banco Supabase da publicação. Não é preciso `.env`.

O app usa módulos ES (`<script type="module">`), que o navegador não carrega a partir de `file://`. Abra sempre por um servidor (`npm start` ou o site publicado), nunca com duplo clique no `index.html`.

## Estrutura do código

O código do navegador fica em `js/`, em módulos ES carregados sem etapa de build:

| Arquivo | Responsabilidade |
|---|---|
| `main.js` | Ponto de entrada: eventos da interface e inicialização. |
| `state.js` | Estado compartilhado da interface (jogos, tela ativa, filtros). |
| `model.js` | Regras de dados sem DOM: validação, mesclagem entre dispositivos e reversão de operações. |
| `format.js` | Formatação de datas, valores e textos. |
| `dom.js` | Atalhos de seleção (`$`, `$$`) e escape de HTML (`esc`). |
| `render.js` | Desenho da interface: cards, painéis, filtros, troca de tela e avisos. |
| `db.js` | Supabase: sessão anônima ou com conta, sincronização e fila de gravação. |
| `igdb.js` | Pesquisa na IGDB pela Edge Function e filtros de plataforma e gênero. |
| `platforms.js` | Consoles por geração, nome de cada plataforma no app, escolha da plataforma de um jogo da IGDB e tipo de aparelho. |
| `icons.js` | Ícones SVG próprios por tipo de aparelho (console, portátil, híbrido, PC etc.). |
| `dialog.js` | Formulário de inclusão e edição de jogos. |
| `analytics.js` | Carrega o Vercel Web Analytics no site publicado (não no servidor local). |
| `covers.js` | Busca em lote das capas que faltam, no ritmo do limite de pesquisas da IGDB. |
| `backup.js` | Exportação e importação do backup em JSON e do CSV do GameEye. |
| `gameye.js` | Leitura do CSV do GameEye e conversão para os jogos da coleção. |

`model.js`, `format.js`, `platforms.js` e `gameye.js` não dependem do navegador e podem ser importados diretamente no Node para testes.

## Testes

Rode `npm test` (Node 18 ou superior). Os testes ficam em `tests/` e cobrem as regras de dados (`model.js`), a formatação (`format.js`), a conversão de plataformas da IGDB e a leitura do CSV do GameEye.

### Testes no navegador (E2E)

Os testes em `tests/e2e/` usam o [Playwright](https://playwright.dev) para abrir o app no navegador e conferir os fluxos principais: cadastro, aviso de repetido, mídia digital, excluir e desfazer, pesquisa e capas da IGDB (no formulário e em lote, com o limite de pesquisas), importação de backup e do GameEye, "Comprei!", sincronização entre dispositivos, conta (sessão anônima, vincular, entrar em conta existente e migração do formato antigo), status de gravação, tela de início, telas, filtros, tema e a tela de celular. Eles servem também de contrato para a migração do app: o app novo precisa passar nos mesmos testes. O Supabase e a IGDB são simulados (`tests/e2e/fixtures/mock-supabase.js`): nenhum teste toca no banco real nem precisa de credenciais. Um teste falha também se aparecer erro no console da página.

```bash
npm install
npx playwright install chromium   # uma vez
npm run test:e2e
```

O Playwright 1.65 pede Node 20 ou superior. O Playwright sobe o `server.mjs` sozinho na porta 3100 (mude com `E2E_PORT`). Para usar o Edge ou o Chrome já instalados em vez do Chromium baixado, rode com `PW_CHANNEL=msedge` ou `PW_CHANNEL=chrome`. O CSV de `tests/e2e/fixtures/gameeye.csv` tem dados inventados no formato do GameEye.

No GitHub, o workflow `.github/workflows/testes.yml` confere a sintaxe dos módulos e roda os testes do Node e os do navegador a cada push e pull request. Um segundo job roda `deno check` e `deno test` na função `supabase/functions/igdb`, para um erro aparecer antes do deploy da função. Para conferir localmente, com o [Deno](https://deno.com) instalado: `deno check --node-modules-dir=none supabase/functions/igdb/index.ts` e `deno test --no-lock --node-modules-dir=none supabase/functions/igdb/`.
