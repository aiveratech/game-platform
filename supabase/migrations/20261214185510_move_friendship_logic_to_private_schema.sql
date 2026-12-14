-- Keep exposed RPC wrappers SECURITY INVOKER; privileged mutations stay private.
create or replace function private.request_friend_internal(_addressee_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _requester_id uuid := auth.uid();
begin
 if _requester_id is null then raise exception 'Authentication required'; end if;
 if _addressee_id is null or _addressee_id = _requester_id then raise exception 'Invalid friend target'; end if;
 if not exists (select 1 from public.profiles where id = _addressee_id) then raise exception 'User not found'; end if;
 if exists (select 1 from public.friendships where requester_id = _addressee_id and addressee_id = _requester_id and status = 'pending') then
  update public.friendships set status='accepted', updated_at=pg_catalog.now() where requester_id=_addressee_id and addressee_id=_requester_id and status='pending'; return;
 end if;
 insert into public.friendships(requester_id,addressee_id,status) values (_requester_id,_addressee_id,'pending');
exception when unique_violation then raise exception 'Friend request already exists';
end; $$;
create or replace function private.respond_friend_request_internal(_requester_id uuid,_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare _user_id uuid := auth.uid();
begin
 if _user_id is null then raise exception 'Authentication required'; end if;
 if _requester_id is null or _requester_id=_user_id then raise exception 'Invalid friend request'; end if;
 update public.friendships set status=case when _accept then 'accepted' else 'declined' end, updated_at=pg_catalog.now()
 where requester_id=_requester_id and addressee_id=_user_id and status='pending';
 if not found then raise exception 'Pending friend request not found'; end if;
end; $$;
create or replace function private.cancel_friend_request_internal(_addressee_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare _user_id uuid := auth.uid();
begin
 if _user_id is null then raise exception 'Authentication required'; end if;
 delete from public.friendships where requester_id=_user_id and addressee_id=_addressee_id and status='pending';
 if not found then raise exception 'Pending outgoing request not found'; end if;
end; $$;
revoke all on function public.request_friend(uuid) from public, anon, authenticated;
revoke all on function public.respond_friend_request(uuid,boolean) from public, anon, authenticated;
revoke all on function public.cancel_friend_request(uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.request_friend_internal(uuid) to authenticated;
grant execute on function private.respond_friend_request_internal(uuid,boolean) to authenticated;
grant execute on function private.cancel_friend_request_internal(uuid) to authenticated;
create or replace function public.request_friend(_addressee_id uuid)
returns void language sql security invoker set search_path = '' as $$ select private.request_friend_internal(_addressee_id); $$;
create or replace function public.respond_friend_request(_requester_id uuid,_accept boolean)
returns void language sql security invoker set search_path = '' as $$ select private.respond_friend_request_internal(_requester_id,_accept); $$;
create or replace function public.cancel_friend_request(_addressee_id uuid)
returns void language sql security invoker set search_path = '' as $$ select private.cancel_friend_request_internal(_addressee_id); $$;
revoke all on function public.request_friend(uuid) from public, anon;
revoke all on function public.respond_friend_request(uuid,boolean) from public, anon;
revoke all on function public.cancel_friend_request(uuid) from public, anon;
grant execute on function public.request_friend(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid,boolean) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;