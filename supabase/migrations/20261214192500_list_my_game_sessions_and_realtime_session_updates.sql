create or replace function private.list_my_game_sessions_internal()
returns table(
  session_id uuid,
  room_id uuid,
  room_name text,
  game_code text,
  game_name text,
  session_status public.game_session_status,
  created_by uuid,
  player_count bigint,
  max_players smallint,
  my_seat smallint,
  state_version bigint
)
language sql
stable
security definer
set search_path=''
as $$
  select s.id, r.id, r.name, s.game_code, g.name, s.status, r.created_by,
    (select count(*) from public.game_players p where p.session_id=s.id and p.left_at is null),
    g.max_players,
    mine.seat,
    s.state_version
  from public.game_players mine
  join public.game_sessions s on s.id=mine.session_id
  join public.game_rooms r on r.id=s.room_id
  join public.games g on g.code=s.game_code
  where mine.user_id=auth.uid()
    and mine.left_at is null
    and s.game_code='okey'
    and s.status in ('waiting','active')
  order by s.created_at desc
  limit 20
$$;

create or replace function public.list_my_game_sessions()
returns table(
  session_id uuid,
  room_id uuid,
  room_name text,
  game_code text,
  game_name text,
  session_status public.game_session_status,
  created_by uuid,
  player_count bigint,
  max_players smallint,
  my_seat smallint,
  state_version bigint
)
language sql
stable
security invoker
set search_path=''
as $$ select * from private.list_my_game_sessions_internal() $$;

revoke all on function private.list_my_game_sessions_internal() from public,anon,authenticated;
grant execute on function private.list_my_game_sessions_internal() to authenticated;
revoke all on function public.list_my_game_sessions() from public,anon;
grant execute on function public.list_my_game_sessions() to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='game_sessions'
  ) then
    alter publication supabase_realtime add table public.game_sessions;
  end if;
end
$$;