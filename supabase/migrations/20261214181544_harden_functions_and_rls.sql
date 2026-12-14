-- Baseline security snapshot for Supabase migration version 20261214181544.
-- Mirrors the deployed private helpers, auth trigger and initial RLS policies.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.on_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
  safe_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  if requested_username !~ '^[a-z0-9_]{3,24}$' then
    safe_username := 'player_' || replace(substr(new.id::text, 1, 8), '-', '');
  else
    safe_username := requested_username;
  end if;

  insert into public.profiles(id, username, display_name)
  values (
    new.id,
    safe_username,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 40), '')
  );

  insert into public.user_roles(user_id, role)
  values (new.id, 'player');
  return new;
end;
$$;

create or replace function private.is_session_member(_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.game_players gp
    where gp.session_id = _session_id
      and gp.user_id = (select auth.uid())
  );
$$;

revoke all on function private.on_auth_user_created() from public, anon, authenticated;
revoke all on function private.is_session_member(uuid) from public, anon;
grant execute on function private.is_session_member(uuid) to authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.on_auth_user_created();

create policy "profiles readable by authenticated users"
on public.profiles for select to authenticated using (true);
create policy "users update own profile"
on public.profiles for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "roles readable by authenticated users"
on public.roles for select to authenticated using (true);
create policy "users read own role assignments"
on public.user_roles for select to authenticated
using (user_id = (select auth.uid()));

create policy "games readable by everyone"
on public.games for select to anon, authenticated using (true);

create policy "rooms readable by authenticated users"
on public.game_rooms for select to authenticated
using (not is_private or created_by = (select auth.uid()));

create policy "participants can read session metadata"
on public.game_sessions for select to authenticated
using (private.is_session_member(id));

create policy "players read own membership row"
on public.game_players for select to authenticated
using (user_id = (select auth.uid()));

create policy "participants can read own move records"
on public.game_moves for select to authenticated
using (actor_id = (select auth.uid()));

create policy "users read friendships involving them"
on public.friendships for select to authenticated
using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));

create policy "users read messages they sent or received"
on public.messages for select to authenticated
using (sender_id = (select auth.uid()) or recipient_id = (select auth.uid()));
create policy "users send messages as themselves"
on public.messages for insert to authenticated
with check (sender_id = (select auth.uid()));

create policy "users submit reports as themselves"
on public.reports for insert to authenticated
with check (reporter_id = (select auth.uid()));
create policy "reporters read own reports"
on public.reports for select to authenticated
using (reporter_id = (select auth.uid()));
