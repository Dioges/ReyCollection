create table if not exists public.collections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  games jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.collections enable row level security;
revoke all on table public.collections from anon;
grant select, insert, update, delete on table public.collections to authenticated;

drop policy if exists "Users manage their own collection" on public.collections;
create policy "Users manage their own collection"
  on public.collections
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Limita o que cada usuário (inclusive anônimo) pode gravar, para impedir que um script
-- encha o armazenamento do projeto. 5.000 jogos e 5 MB (tamanho já comprimido pelo Postgres)
-- ficam muito acima do uso normal de uma coleção.
alter table public.collections drop constraint if exists collections_games_limits;
alter table public.collections add constraint collections_games_limits check (
  jsonb_typeof(games) = 'array'
  and jsonb_array_length(games) <= 5000
  and pg_column_size(games) <= 5 * 1024 * 1024
);

-- Marca a coleção de uma sessão anônima cujos jogos foram levados para uma conta existente
-- ("Já tem uma conta? Entrar"). A limpeza de cleanup-anonymous.sql apaga essas sessões depois de 30 dias.
-- O app limpa a marca se o login não for concluído e a sessão anônima continuar em uso.
alter table public.collections add column if not exists transferred_at timestamptz;

-- Limite de pesquisas na IGDB por usuário (inclusive anônimo), para que um script não esgote a cota
-- da IGDB. A Edge Function "igdb" chama igdb_consume_search() antes de cada pesquisa que não está em cache.
-- A tabela não tem políticas: só a função (security definer) lê e grava.
create table if not exists public.igdb_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null default now(),
  minute_count integer not null default 0,
  day_start timestamptz not null default now(),
  day_count integer not null default 0
);

alter table public.igdb_usage enable row level security;
revoke all on table public.igdb_usage from anon, authenticated;

-- Conta uma pesquisa do usuário atual. Devolve false se ele passou de 20 pesquisas por minuto
-- ou de 2.000 por dia (nesse caso a pesquisa não é contada).
create or replace function public.igdb_consume_search()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  rec public.igdb_usage;
begin
  if uid is null then
    return false;
  end if;
  insert into public.igdb_usage (user_id) values (uid) on conflict (user_id) do nothing;
  select * into rec from public.igdb_usage where user_id = uid for update;
  if rec.minute_start < now() - interval '1 minute' then
    rec.minute_start := now();
    rec.minute_count := 0;
  end if;
  if rec.day_start < now() - interval '1 day' then
    rec.day_start := now();
    rec.day_count := 0;
  end if;
  if rec.minute_count >= 20 or rec.day_count >= 2000 then
    return false;
  end if;
  update public.igdb_usage
     set minute_start = rec.minute_start, minute_count = rec.minute_count + 1,
         day_start = rec.day_start, day_count = rec.day_count + 1
   where user_id = uid;
  return true;
end;
$$;

revoke all on function public.igdb_consume_search() from public, anon;
grant execute on function public.igdb_consume_search() to authenticated;

-- Qual limite o usuário atual atingiu, depois de igdb_consume_search() devolver false: 'day' (2.000 por dia)
-- ou 'minute' (20 por minuto), e quando ele volta (reset_at). Só lê; a Edge Function usa a resposta para
-- o app saber se vale esperar um minuto ou se a busca só continua no dia seguinte.
create or replace function public.igdb_search_limit()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when u.day_count >= 2000 and u.day_start >= now() - interval '1 day'
      then jsonb_build_object('limit', 'day', 'reset_at', u.day_start + interval '1 day')
    else jsonb_build_object('limit', 'minute', 'reset_at', u.minute_start + interval '1 minute')
  end
  from public.igdb_usage u
  where u.user_id = auth.uid();
$$;

revoke all on function public.igdb_search_limit() from public, anon;
grant execute on function public.igdb_search_limit() to authenticated;

-- Cache das consultas às fontes de jogos (IGDB e, depois, outras), compartilhado por todos os usuários:
-- a mesma pesquisa ou a mesma capa não é buscada de novo, e uma consulta respondida pelo cache não gasta
-- a cota de ninguém. A chave diz a fonte e o tipo de consulta (ex.: "igdb:search:[...]", "igdb:cover:1942").
-- Sem políticas de acesso: só a Edge Function, com a chave secreta do projeto, lê e grava. Se os navegadores
-- pudessem gravar, alguém poderia pôr resultados falsos que os outros veriam.
create table if not exists public.search_cache (
  key text primary key,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists search_cache_expires_at on public.search_cache (expires_at);
alter table public.search_cache enable row level security;
revoke all on table public.search_cache from anon, authenticated;

-- Lê várias chaves de uma vez (as capas de uma busca em lote chegam a 500), ignorando as vencidas.
create or replace function public.search_cache_get(keys text[])
returns table (key text, payload jsonb)
language sql
stable
set search_path = ''
as $$
  select c.key, c.payload from public.search_cache c
  where c.key = any(keys) and c.expires_at > now();
$$;

-- Grava (ou renova) entradas: [{ "key": ..., "payload": ..., "ttl": segundos }]. Aproveita para apagar
-- até 500 entradas vencidas, para a tabela não crescer sem limite.
create or replace function public.search_cache_put(entries jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.search_cache (key, payload, expires_at)
  select e->>'key', e->'payload', now() + make_interval(secs => (e->>'ttl')::int)
  from jsonb_array_elements(entries) e
  where e->>'key' is not null and e ? 'payload' and (e->>'ttl')::int > 0
  on conflict (key) do update
    set payload = excluded.payload, expires_at = excluded.expires_at, created_at = now();
  delete from public.search_cache
  where key in (select key from public.search_cache where expires_at < now() limit 500);
$$;

revoke all on function public.search_cache_get(text[]) from public, anon, authenticated;
revoke all on function public.search_cache_put(jsonb) from public, anon, authenticated;
grant execute on function public.search_cache_get(text[]) to service_role;
grant execute on function public.search_cache_put(jsonb) to service_role;
