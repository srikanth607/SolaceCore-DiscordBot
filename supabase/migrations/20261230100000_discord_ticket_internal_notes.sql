create table if not exists public.discord_ticket_notes (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null,
 ticket_id uuid not null references public.discord_tickets(id) on delete cascade,
 channel_id text not null,
 author_user_id text not null,
 note text not null,
 created_at timestamptz not null default now()
);
create index if not exists discord_ticket_notes_ticket_idx on public.discord_ticket_notes(guild_id,ticket_id,created_at desc);
alter table public.discord_ticket_notes enable row level security;

create index if not exists discord_ticket_notes_ticket_fk_idx on public.discord_ticket_notes(ticket_id);
