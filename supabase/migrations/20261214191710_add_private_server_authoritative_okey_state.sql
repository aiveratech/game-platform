create table if not exists private.okey_game_states(session_id uuid primary key references public.game_sessions(id) on delete cascade,state jsonb not null,version bigint not null default 0,updated_at timestamptz not null default now());
alter table private.okey_game_states enable row level security;
revoke all on table private.okey_game_states from public,anon,authenticated;
create index if not exists game_players_active_seat_idx on public.game_players(session_id,seat) where left_at is null;
