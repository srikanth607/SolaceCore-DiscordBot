-- Persist Discord event message IDs so the standalone worker edits one message per event.
create table if not exists public.discord_event_messages (
  event_id uuid primary key references public.server_events(id) on delete cascade,
  discord_channel_id text not null,
  discord_message_id text not null,
  content_hash text not null,
  last_status text not null,
  updated_at timestamptz not null default now()
);

alter table public.discord_event_messages enable row level security;
revoke all on public.discord_event_messages from anon, authenticated;
grant all on public.discord_event_messages to service_role;
