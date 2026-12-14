-- Restrict direct messages to accepted friends and allow recipients to mark messages read.
drop policy if exists "users send messages as themselves" on public.messages;
create policy "friends can send messages"
on public.messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and sender_id <> recipient_id
  and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and (
        (f.requester_id = sender_id and f.addressee_id = recipient_id)
        or (f.requester_id = recipient_id and f.addressee_id = sender_id)
      )
  )
);

create policy "recipients mark messages read"
on public.messages for update to authenticated
using (recipient_id = (select auth.uid()))
with check (recipient_id = (select auth.uid()));

revoke update on public.messages from authenticated;
grant update (read_at) on public.messages to authenticated;

create index if not exists messages_conversation_created_idx
on public.messages (sender_id, recipient_id, created_at desc);
create index if not exists messages_unread_recipient_idx
on public.messages (recipient_id, created_at desc)
where read_at is null;
