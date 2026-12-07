-- Limpeza de contas anônimas abandonadas.
--
-- Cada visita sem login cria um usuário anônimo. Esta rotina apaga apenas os que:
--   * são anônimos;
--   * foram criados há mais de 30 dias;
--   * não usaram nenhuma sessão nos últimos 30 dias;
--   * não têm jogos (sem linha em collections, ou com a lista vazia), ou tiveram os jogos levados
--     para uma conta existente há mais de 30 dias (collections.transferred_at, gravado pelo app
--     no fluxo "Já tem uma conta? Entrar").
-- Contas anônimas com jogos que não foram transferidos nunca são apagadas: podem ser de alguém
-- que usa o app sem login.
-- A linha em public.collections é removida junto (on delete cascade).
--
-- Rode no SQL Editor do Supabase, depois de schema.sql (que cria a coluna transferred_at). A parte 1 cria a função; a parte 2 agenda a execução diária.

-- 1) Função de limpeza: devolve quantas contas foram apagadas.
create or replace function public.cleanup_abandoned_anonymous_users()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from auth.users u
  where u.is_anonymous
    and u.created_at < now() - interval '30 days'
    and not exists (
      select 1 from auth.sessions s
      where s.user_id = u.id and s.updated_at > now() - interval '30 days'
    )
    and not exists (
      select 1 from public.collections c
      where c.user_id = u.id
        and jsonb_array_length(c.games) > 0
        and (c.transferred_at is null or c.transferred_at > now() - interval '30 days')
    );
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- Só o banco (e o agendador) podem chamar a função; nunca o site.
revoke all on function public.cleanup_abandoned_anonymous_users() from public, anon, authenticated;

-- 2) Agendamento diário às 04:00 UTC com pg_cron.
--    Se o pg_cron não estiver ativo, habilite em Database > Extensions (ou pela linha abaixo).
create extension if not exists pg_cron;
select cron.unschedule('cleanup-abandoned-anonymous-users')
where exists (select 1 from cron.job where jobname = 'cleanup-abandoned-anonymous-users');
select cron.schedule(
  'cleanup-abandoned-anonymous-users',
  '0 4 * * *',
  'select public.cleanup_abandoned_anonymous_users()'
);

-- Para conferir antes de apagar, rode só a consulta abaixo (não altera nada):
-- select count(*) from auth.users u
-- where u.is_anonymous and u.created_at < now() - interval '30 days'
--   and not exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at > now() - interval '30 days')
--   and not exists (select 1 from public.collections c where c.user_id = u.id and jsonb_array_length(c.games) > 0
--                   and (c.transferred_at is null or c.transferred_at > now() - interval '30 days'));
