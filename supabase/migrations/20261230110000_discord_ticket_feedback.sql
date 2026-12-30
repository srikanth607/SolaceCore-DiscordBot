create table if not exists public.discord_ticket_feedback (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null,
 ticket_id uuid not null references public.discord_tickets(id) on delete cascade,
 discord_user_id text not null,
 rating integer not null check(rating between 1 and 5),
 created_at timestamptz not null default now(),
 unique(ticket_id,discord_user_id)
);
create index if not exists discord_ticket_feedback_guild_idx on public.discord_ticket_feedback(guild_id,created_at desc);
alter table public.discord_ticket_feedback enable row level security;
