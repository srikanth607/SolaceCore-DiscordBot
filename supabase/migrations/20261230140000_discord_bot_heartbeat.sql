create table if not exists public.discord_bot_heartbeat (
  guild_id text primary key,
  bot_user text not null default '',
  bot_version text not null default '',
  status text not null default 'OFFLINE' check (status in ('ONLINE','OFFLINE')),
  last_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.discord_bot_heartbeat enable row level security;
