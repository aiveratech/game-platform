create table if not exists public.okey_game_states(session_id uuid primary key references public.game_sessions(id) on delete cascade,state jsonb not null,version bigint not null default 0,updated_at timestamptz not null default now());
alter table public.okey_game_states enable row level security;
revoke all on table public.okey_game_states from public,anon,authenticated;
grant all on table public.okey_game_states to service_role;
