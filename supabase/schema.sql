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
