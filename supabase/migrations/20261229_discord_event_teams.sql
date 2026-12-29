create table if not exists public.discord_event_team_settings (
  event_id uuid primary key references public.server_events(id) on delete cascade,
  guild_id text not null,
  teams_enabled boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.discord_event_teams (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.server_events(id) on delete cascade,
  guild_id text not null,
  name text not null,
  category_id text,
  text_channel_id text,
  voice_channel_id text,
  captain_discord_user_id text,
  captain_vote_open boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  unique(event_id, name),
  unique(text_channel_id),
  unique(voice_channel_id)
);
create table if not exists public.discord_event_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.discord_event_teams(id) on delete cascade,
  event_id uuid not null references public.server_events(id) on delete cascade,
  guild_id text not null,
  discord_user_id text not null,
  joined_at timestamptz not null default now(),
  unique(team_id, discord_user_id),
  unique(event_id, discord_user_id)
);
create table if not exists public.discord_event_team_votes (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.discord_event_teams(id) on delete cascade,
  voter_discord_user_id text not null,
  candidate_discord_user_id text not null,
  created_at timestamptz not null default now(),
  unique(team_id, voter_discord_user_id)
);
create index if not exists discord_event_teams_event_idx on public.discord_event_teams(event_id);
create index if not exists discord_event_team_members_team_idx on public.discord_event_team_members(team_id);
create index if not exists discord_event_team_votes_team_idx on public.discord_event_team_votes(team_id);
alter table public.discord_event_team_settings enable row level security;
alter table public.discord_event_teams enable row level security;
alter table public.discord_event_team_members enable row level security;
alter table public.discord_event_team_votes enable row level security;
