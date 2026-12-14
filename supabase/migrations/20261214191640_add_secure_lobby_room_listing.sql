create or replace function private.list_lobby_rooms_internal()
returns table(room_id uuid,game_code text,game_name text,room_name text,is_private boolean,created_by uuid,session_id uuid,session_status public.game_session_status,player_count bigint,max_players smallint)
language sql stable security definer set search_path=''
as $$
 select r.id,r.game_code,g.name,r.name,r.is_private,r.created_by,s.id,s.status,
 (select count(*) from public.game_players p where p.session_id=s.id and p.left_at is null),g.max_players
 from public.game_rooms r join public.games g on g.code=r.game_code join public.game_sessions s on s.room_id=r.id and s.status='waiting'
 where g.is_enabled=true and (not r.is_private or r.created_by=auth.uid() or exists(select 1 from public.room_invites i where i.room_id=r.id and i.invitee_id=auth.uid() and i.status='pending'))
 order by r.created_at desc limit 100
$$;
create or replace function public.list_lobby_rooms()
returns table(room_id uuid,game_code text,game_name text,room_name text,is_private boolean,created_by uuid,session_id uuid,session_status public.game_session_status,player_count bigint,max_players smallint)
language sql stable security invoker set search_path='' as $$ select * from private.list_lobby_rooms_internal() $$;
revoke all on function private.list_lobby_rooms_internal() from public,anon,authenticated;
grant execute on function private.list_lobby_rooms_internal() to authenticated;
revoke all on function public.list_lobby_rooms() from public,anon;
grant execute on function public.list_lobby_rooms() to authenticated;
