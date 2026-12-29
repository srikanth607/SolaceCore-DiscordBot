-- SolaceCore Discord integration: additive tables only; existing player data is preserved.
alter table public.linked_accounts
  add column if not exists discord_user_id text;

create unique index if not exists linked_accounts_discord_user_id_unique
  on public.linked_accounts(discord_user_id)
  where discord_user_id is not null;

create table if not exists public.discord_link_challenges (
  id uuid primary key default gen_random_uuid(),
  discord_user_id text not null,
  discord_username text not null,
  minecraft_username text not null,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists discord_link_challenges_user_created_idx
  on public.discord_link_challenges(discord_user_id, created_at desc);

create table if not exists public.discord_guild_settings (
  guild_id text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.discord_moderation_logs (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  target_user_id text,
  target_tag text,
  moderator_user_id text not null,
  moderator_tag text,
  action text not null,
  reason text,
  duration_seconds bigint,
  created_at timestamptz not null default now()
);
create index if not exists discord_moderation_logs_guild_created_idx
  on public.discord_moderation_logs(guild_id, created_at desc);
create index if not exists discord_moderation_logs_target_idx
  on public.discord_moderation_logs(guild_id, target_user_id, created_at desc);

create table if not exists public.discord_tickets (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  channel_id text not null unique,
  opener_user_id text not null,
  opener_tag text,
  category text not null default 'general',
  status text not null default 'OPEN',
  claimed_by text,
  closed_by text,
  close_reason text,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists discord_tickets_guild_status_idx
  on public.discord_tickets(guild_id, status, created_at desc);

create table if not exists public.discord_suggestions (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  channel_id text not null,
  message_id text,
  author_user_id text not null,
  author_tag text,
  suggestion text not null,
  status text not null default 'PENDING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.discord_link_challenges enable row level security;
alter table public.discord_guild_settings enable row level security;
alter table public.discord_moderation_logs enable row level security;
alter table public.discord_tickets enable row level security;
alter table public.discord_suggestions enable row level security;

revoke all on public.discord_link_challenges, public.discord_guild_settings,
  public.discord_moderation_logs, public.discord_tickets, public.discord_suggestions
  from anon, authenticated;
grant all on public.discord_link_challenges, public.discord_guild_settings,
  public.discord_moderation_logs, public.discord_tickets, public.discord_suggestions
  to service_role;
