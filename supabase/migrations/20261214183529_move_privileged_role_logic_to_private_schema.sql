-- Keep the privileged implementation outside exposed API schemas.
-- The public RPC is SECURITY INVOKER and delegates to a locked-down private helper.
drop function if exists public.set_user_role(uuid, public.platform_role, boolean);

create or replace function private.set_user_role_internal(
  _target_user_id uuid,
  _role public.platform_role,
  _enabled boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _actor_id uuid := (select auth.uid());
  _action text;
begin
  if _actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not private.has_any_role(array['super_admin']::public.platform_role[]) then
    raise exception 'Only super administrators can manage platform roles'
      using errcode = '42501';
  end if;

  if _target_user_id is null then
    raise exception 'Target user is required' using errcode = '22023';
  end if;

  if _role = 'guest' then
    raise exception 'Guest is an implicit unauthenticated role and cannot be assigned'
      using errcode = '22023';
  end if;

  if _enabled then
    insert into public.user_roles(user_id, role, assigned_by)
    values (_target_user_id, _role, _actor_id)
    on conflict (user_id, role) do nothing;
    _action := 'role.grant';
  else
    delete from public.user_roles
    where user_id = _target_user_id and role = _role;
    _action := 'role.revoke';
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (
    _actor_id,
    _action,
    'user',
    _target_user_id::text,
    jsonb_build_object('role', _role::text, 'enabled', _enabled)
  );
end;
$$;

revoke all on function private.set_user_role_internal(uuid, public.platform_role, boolean) from public, anon;
grant execute on function private.set_user_role_internal(uuid, public.platform_role, boolean) to authenticated;

create or replace function public.set_user_role(
  _target_user_id uuid,
  _role public.platform_role,
  _enabled boolean default true
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.set_user_role_internal(_target_user_id, _role, _enabled);
end;
$$;

revoke all on function public.set_user_role(uuid, public.platform_role, boolean) from public, anon;
grant execute on function public.set_user_role(uuid, public.platform_role, boolean) to authenticated;
