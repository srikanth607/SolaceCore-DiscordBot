create table if not exists public.discord_giveaways (
 id uuid primary key default gen_random_uuid(), guild_id text not null, channel_id text not null,
 message_id text, host_user_id text not null, prize text not null, winner_count integer not null default 1,
 ends_at timestamptz not null, status text not null default 'OPEN', winners jsonb not null default '[]'::jsonb,
 ended_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.discord_giveaway_entries (
 id uuid primary key default gen_random_uuid(), giveaway_id uuid not null references public.discord_giveaways(id) on delete cascade,
 discord_user_id text not null, created_at timestamptz not null default now(), unique(giveaway_id,discord_user_id)
);
create table if not exists public.discord_polls (
 id uuid primary key default gen_random_uuid(), guild_id text not null, channel_id text not null, message_id text,
 creator_user_id text not null, question text not null, options jsonb not null, ends_at timestamptz not null,
 status text not null default 'OPEN', created_at timestamptz not null default now()
);
create table if not exists public.discord_poll_votes (
 id uuid primary key default gen_random_uuid(), poll_id uuid not null references public.discord_polls(id) on delete cascade,
 discord_user_id text not null, option_index integer not null check(option_index >= 0), created_at timestamptz not null default now(),
 unique(poll_id,discord_user_id)
);
create table if not exists public.discord_suggestions (
 id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text not null, idea text not null,
 status text not null default 'PENDING', channel_id text, message_id text, reviewed_by text, reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.discord_member_case_notes (
 id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text not null,
 author_user_id text not null, note text not null, created_at timestamptz not null default now()
);
create index if not exists discord_giveaways_due_idx on public.discord_giveaways(status,ends_at);
create index if not exists discord_suggestions_review_idx on public.discord_suggestions(guild_id,status,created_at desc);
create index if not exists discord_case_notes_member_idx on public.discord_member_case_notes(guild_id,discord_user_id,created_at desc);

alter table public.discord_giveaways enable row level security;
alter table public.discord_giveaway_entries enable row level security;
alter table public.discord_polls enable row level security;
alter table public.discord_poll_votes enable row level security;
alter table public.discord_suggestions enable row level security;
alter table public.discord_member_case_notes enable row level security;
