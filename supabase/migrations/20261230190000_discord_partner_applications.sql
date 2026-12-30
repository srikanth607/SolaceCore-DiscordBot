create table if not exists public.discord_partner_applications (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  discord_user_id text not null,
  discord_tag text,
  server_name text not null,
  invite_url text not null,
  about text not null,
  activities text not null,
  goals text not null,
  status text not null default 'PENDING' check (status in ('PENDING','ACCEPTED','REJECTED')),
  review_channel_id text,
  review_message_id text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists discord_partner_applications_user_status_idx
  on public.discord_partner_applications(guild_id,discord_user_id,status);
create index if not exists discord_partner_applications_status_idx
  on public.discord_partner_applications(guild_id,status,created_at desc);
alter table public.discord_partner_applications enable row level security;
