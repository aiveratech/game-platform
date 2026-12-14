-- Least-privilege grants and server-controlled staff permissions.
create or replace function private.has_any_role(_roles public.platform_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = any(_roles)
  );
$$;

revoke all on function private.has_any_role(public.platform_role[]) from public, anon;
grant execute on function private.has_any_role(public.platform_role[]) to authenticated;

create policy "staff read all reports"
on public.reports for select to authenticated
using (private.has_any_role(array['moderator','admin','super_admin']::public.platform_role[]));

create policy "staff update report status"
on public.reports for update to authenticated
using (private.has_any_role(array['moderator','admin','super_admin']::public.platform_role[]))
with check (private.has_any_role(array['moderator','admin','super_admin']::public.platform_role[]));

create policy "administrators read audit logs"
on public.audit_logs for select to authenticated
using (private.has_any_role(array['admin','super_admin']::public.platform_role[]));

create policy "administrators read role assignments"
on public.user_roles for select to authenticated
using (private.has_any_role(array['admin','super_admin']::public.platform_role[]));

-- Remove broad default table grants, then grant only the operations required by the client.
revoke all privileges on all tables in schema public from anon, authenticated;
revoke all privileges on all sequences in schema public from anon, authenticated;

grant select on public.games to anon, authenticated;
grant select, update (username, display_name, avatar_url, bio, updated_at)
  on public.profiles to authenticated;
grant select on public.roles, public.user_roles, public.game_rooms,
  public.game_sessions, public.game_players, public.game_moves, public.friendships
  to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert on public.reports to authenticated;
grant update (status, resolved_at) on public.reports to authenticated;
grant select on public.audit_logs to authenticated;
