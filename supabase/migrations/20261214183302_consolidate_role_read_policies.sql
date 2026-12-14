drop policy "reporters read own reports" on public.reports;
drop policy "staff read all reports" on public.reports;
create policy "reporters and staff read reports"
on public.reports for select to authenticated
using (
  reporter_id = (select auth.uid())
  or private.has_any_role(array['moderator','admin','super_admin']::public.platform_role[])
);

drop policy "users read own role assignments" on public.user_roles;
drop policy "administrators read role assignments" on public.user_roles;
create policy "users and administrators read role assignments"
on public.user_roles for select to authenticated
using (
  user_id = (select auth.uid())
  or private.has_any_role(array['admin','super_admin']::public.platform_role[])
);