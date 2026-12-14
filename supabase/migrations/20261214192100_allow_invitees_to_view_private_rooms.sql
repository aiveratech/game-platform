drop policy if exists "rooms readable by authenticated users" on public.game_rooms;
create policy "rooms visible to lobby or invitee" on public.game_rooms for select to authenticated
using ((not is_private) or created_by=(select auth.uid()) or exists(select 1 from public.room_invites i where i.room_id=game_rooms.id and i.invitee_id=(select auth.uid()) and i.status='pending'));
create or replace function private.join_game_room_internal(_room_id uuid, _invite_id uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_room public.game_rooms%rowtype; v_session uuid; v_seat smallint; v_max smallint;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select * into v_room from public.game_rooms where id=_room_id for update;
 if not found then raise exception 'Room not found'; end if;
 select id into v_session from public.game_sessions where room_id=_room_id and status='waiting' for update;
 if v_session is null then raise exception 'Room is not accepting players'; end if;
 if v_room.is_private then
  if _invite_id is null or not exists(select 1 from public.room_invites i where i.id=_invite_id and i.room_id=_room_id and i.invitee_id=v_user and i.status='pending') then raise exception 'A valid room invitation is required'; end if;
  update public.room_invites set status='accepted',responded_at=now() where id=_invite_id;
 end if;
 select max_players into v_max from public.games where code=v_room.game_code and is_enabled=true;
 if v_max is null then raise exception 'Game is unavailable'; end if;
 if exists(select 1 from public.game_players where session_id=v_session and user_id=v_user and left_at is null) then return v_session; end if;
 select slots.seat into v_seat from generate_series(1,v_max) as slots(seat) where not exists(select 1 from public.game_players p where p.session_id=v_session and p.seat=slots.seat and p.left_at is null) order by slots.seat limit 1;
 if v_seat is null then raise exception 'Room is full'; end if;
 insert into public.game_players(session_id,user_id,seat) values(v_session,v_user,v_seat) on conflict(session_id,user_id) do update set seat=excluded.seat,joined_at=now(),left_at=null;
 return v_session;
end $$;
