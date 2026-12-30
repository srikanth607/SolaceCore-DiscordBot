create table if not exists public.discord_giveaways (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  channel_id text not null,
  message_id text,
  creator_user_id text not null,
  prize text not null,
  winner_count integer not null default 1 check (winner_count between 1 and 10),
  ends_at timestamptz not null,
  status text not null default 'OPEN' check (status in ('OPEN','ENDED','CANCELLED')),
  winners text[] not null default '{}',
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists discord_giveaways_due_idx
  on public.discord_giveaways (ends_at) where status = 'OPEN';
create table if not exists public.discord_giveaway_entries (
  id uuid primary key default gen_random_uuid(),
  giveaway_id uuid not null references public.discord_giveaways(id) on delete cascade,
  discord_user_id text not null,
  created_at timestamptz not null default now(),
  unique (giveaway_id, discord_user_id)
);
create index if not exists discord_giveaway_entries_giveaway_idx
  on public.discord_giveaway_entries (giveaway_id);
