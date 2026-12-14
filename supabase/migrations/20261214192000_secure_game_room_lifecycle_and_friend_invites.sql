-- Secure room lifecycle and friend invitations. All writes go through private SECURITY DEFINER functions.
create table if not exists public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (inviter_id <> invitee_id),
  unique (room_id, invitee_id)
);
alter table public.room_invites enable row level security;
create policy "room invite participants can read" on public.room_invites
for select to authenticated
using (inviter_id = (select auth.uid()) or invitee_id = (select auth.uid()));
revoke all on public.room_invites from anon, authenticated;
grant select on public.room_invites to authenticated;
create unique index if not exists game_sessions_one_open_per_room on public.game_sessions(room_id) where status in ('waiting','active');
create index if not exists room_invites_invitee_status_idx on public.room_invites(invitee_id,status,created_at desc);
create or replace function private.create_game_room_internal(_game_code text, _name text, _is_private boolean default false)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_room uuid; v_session uuid; v_max smallint;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if char_length(trim(_name)) not between 2 and 60 then raise exception 'Room name must be 2-60 characters'; end if;
 select max_players into v_max from public.games where code=_game_code and is_enabled=true;
 if v_max is null then raise exception 'Game is unavailable'; end if;
 insert into public.game_rooms(game_code,name,is_private,created_by) values(_game_code,trim(_name),coalesce(_is_private,false),v_user) returning id into v_room;
 insert into public.game_sessions(room_id,game_code,status) values(v_room,_game_code,'waiting') returning id into v_session;
 insert into public.game_players(session_id,user_id,seat) values(v_session,v_user,1);
 return v_room;
end $$;
create or replace function private.invite_friend_to_room_internal(_room_id uuid, _invitee_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_invite uuid; v_room public.game_rooms%rowtype;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select * into v_room from public.game_rooms where id=_room_id;
 if not found or v_room.created_by <> v_user then raise exception 'Only the room owner can invite'; end if;
 if not exists(select 1 from public.friendships f where f.status='accepted' and ((f.requester_id=v_user and f.addressee_id=_invitee_id) or (f.requester_id=_invitee_id and f.addressee_id=v_user))) then raise exception 'Invitations are limited to accepted friends'; end if;
 if not exists(select 1 from public.game_sessions s where s.room_id=_room_id and s.status='waiting') then raise exception 'Room is not waiting'; end if;
 insert into public.room_invites(room_id,inviter_id,invitee_id,status) values(_room_id,v_user,_invitee_id,'pending')
 on conflict(room_id,invitee_id) do update set inviter_id=excluded.inviter_id,status='pending',created_at=now(),responded_at=null returning id into v_invite;
 return v_invite;
end $$;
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
 select slots.seat into v_seat from generate_series(1,v_max) as slots(seat)
 where not exists(select 1 from public.game_players p where p.session_id=v_session and p.seat=slots.seat and p.left_at is null)
 order by slots.seat limit 1;
 if v_seat is null then raise exception 'Room is full'; end if;
 insert into public.game_players(session_id,user_id,seat) values(v_session,v_user,v_seat)
 on conflict(session_id,user_id) do update set seat=excluded.seat,joined_at=now(),left_at=null;
 return v_session;
end $$;
create or replace function private.leave_game_room_internal(_session_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 update public.game_players set left_at=now() where session_id=_session_id and user_id=v_user and left_at is null;
 return found;
end $$;
create or replace function public.create_game_room(_game_code text,_name text,_is_private boolean default false) returns uuid language sql security invoker set search_path = '' as $$ select private.create_game_room_internal(_game_code,_name,_is_private) $$;
create or replace function public.invite_friend_to_room(_room_id uuid,_invitee_id uuid) returns uuid language sql security invoker set search_path = '' as $$ select private.invite_friend_to_room_internal(_room_id,_invitee_id) $$;
create or replace function public.join_game_room(_room_id uuid,_invite_id uuid default null) returns uuid language sql security invoker set search_path = '' as $$ select private.join_game_room_internal(_room_id,_invite_id) $$;
create or replace function public.leave_game_room(_session_id uuid) returns boolean language sql security invoker set search_path = '' as $$ select private.leave_game_room_internal(_session_id) $$;
revoke all on function private.create_game_room_internal(text,text,boolean) from public,anon,authenticated;
revoke all on function private.invite_friend_to_room_internal(uuid,uuid) from public,anon,authenticated;
revoke all on function private.join_game_room_internal(uuid,uuid) from public,anon,authenticated;
revoke all on function private.leave_game_room_internal(uuid) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.create_game_room_internal(text,text,boolean) to authenticated;
grant execute on function private.invite_friend_to_room_internal(uuid,uuid) to authenticated;
grant execute on function private.join_game_room_internal(uuid,uuid) to authenticated;
grant execute on function private.leave_game_room_internal(uuid) to authenticated;
revoke all on function public.create_game_room(text,text,boolean) from public,anon;
revoke all on function public.invite_friend_to_room(uuid,uuid) from public,anon;
revoke all on function public.join_game_room(uuid,uuid) from public,anon;
revoke all on function public.leave_game_room(uuid) from public,anon;
grant execute on function public.create_game_room(text,text,boolean) to authenticated;
grant execute on function public.invite_friend_to_room(uuid,uuid) to authenticated;
grant execute on function public.join_game_room(uuid,uuid) to authenticated;
grant execute on function public.leave_game_room(uuid) to authenticated;
