-- Baseline schema snapshot for Supabase migration version 20261214181529.
-- This file mirrors the already-provisioned game-platform database.
-- Do not re-apply to an existing database whose migration history contains this version.

create extension if not exists pgcrypto;

create type public.platform_role as enum ('guest', 'player', 'moderator', 'admin', 'super_admin');
create type public.game_session_status as enum ('waiting', 'active', 'finished', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 24),
  display_name text check (display_name is null or char_length(display_name) <= 40),
  avatar_url text,
  bio text check (bio is null or char_length(bio) <= 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.roles (
  role public.platform_role primary key,
  description text not null
);

insert into public.roles(role, description) values
  ('guest', 'Public read-only visitor'),
  ('player', 'Standard registered player'),
  ('moderator', 'Limited moderation operations'),
  ('admin', 'Platform operations administrator'),
  ('super_admin', 'Platform-wide privileged administrator');

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.platform_role not null references public.roles(role),
  assigned_by uuid references public.profiles(id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.games (
  code text primary key,
  name text not null,
  is_enabled boolean not null default false,
  min_players smallint not null check (min_players > 0),
  max_players smallint not null check (max_players >= min_players),
  created_at timestamptz not null default now()
);

insert into public.games(code, name, is_enabled, min_players, max_players) values
  ('okey', 'Okey', false, 2, 4),
  ('okey_101', '101 Okey', false, 2, 4),
  ('batak', 'Batak', false, 4, 4),
  ('ihale', 'İhale', false, 4, 4),
  ('tavla', 'Tavla', false, 2, 2),
  ('pisti', 'Pişti', false, 2, 4),
  ('chess', 'Satranç', false, 2, 2),
  ('checkers', 'Dama', false, 2, 2);

create table public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  game_code text not null references public.games(code),
  name text not null check (char_length(name) between 2 and 60),
  is_private boolean not null default false,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id),
  game_code text not null references public.games(code),
  status public.game_session_status not null default 'waiting',
  state_version bigint not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.game_players (
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  seat smallint not null check (seat between 1 and 4),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (session_id, user_id),
  unique (session_id, seat)
);

create table public.game_moves (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  command_id uuid not null,
  state_version bigint not null,
  move_type text not null,
  created_at timestamptz not null default now(),
  unique (session_id, command_id),
  unique (session_id, state_version)
);

create table public.friendships (
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id),
  recipient_id uuid not null references public.profiles(id),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id),
  reported_user_id uuid references public.profiles(id),
  category text not null,
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index game_sessions_room_status_idx on public.game_sessions(room_id, status);
create index game_players_user_idx on public.game_players(user_id);
create index game_moves_session_version_idx on public.game_moves(session_id, state_version);
create index messages_recipient_created_idx on public.messages(recipient_id, created_at desc);
create index reports_status_created_idx on public.reports(status, created_at);

alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.games enable row level security;
alter table public.game_rooms enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_players enable row level security;
alter table public.game_moves enable row level security;
alter table public.friendships enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.audit_logs enable row level security;
