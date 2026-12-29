-- SolaceCore Discord ecosystem expansion. Additive only; never resets player or event data.
create table if not exists public.discord_member_progress (
  guild_id text not null, discord_user_id text not null, xp bigint not null default 0,
  level integer not null default 0, reputation integer not null default 0,
  last_xp_at timestamptz, updated_at timestamptz not null default now(),
  primary key(guild_id,discord_user_id)
);
create table if not exists public.discord_xp_transactions (
  id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text not null,
  amount integer not null, reason text not null default 'message', created_at timestamptz not null default now()
);
create index if not exists discord_xp_transactions_user_idx on public.discord_xp_transactions(guild_id,discord_user_id,created_at desc);
create table if not exists public.discord_rewards (
  id uuid primary key default gen_random_uuid(), guild_id text not null, name text not null,
  description text, cost_xp bigint not null default 0, role_id text, enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.discord_reward_redemptions (
  id uuid primary key default gen_random_uuid(), reward_id uuid not null references public.discord_rewards(id),
  guild_id text not null, discord_user_id text not null, status text not null default 'PENDING',
  reviewed_by text, created_at timestamptz not null default now(), reviewed_at timestamptz
);
create table if not exists public.discord_staff_applications (
  id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text not null,
  discord_tag text, minecraft_username text, position text not null, answers jsonb not null default '{}'::jsonb,
  status text not null default 'SUBMITTED', reviewer_id text, reviewer_notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists discord_staff_applications_status_idx on public.discord_staff_applications(guild_id,status,created_at desc);
create table if not exists public.discord_staff_records (
  id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text not null,
  action text not null, details jsonb not null default '{}'::jsonb, actor_id text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.discord_event_registrations (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references public.server_events(id) on delete cascade,
  discord_user_id text not null, minecraft_username text, status text not null default 'REGISTERED',
  checked_in_at timestamptz, created_at timestamptz not null default now(),
  unique(event_id,discord_user_id)
);
create index if not exists discord_event_registrations_event_idx on public.discord_event_registrations(event_id,status);
create table if not exists public.discord_voice_rooms (
  id uuid primary key default gen_random_uuid(), guild_id text not null, channel_id text not null unique,
  owner_user_id text not null, created_at timestamptz not null default now(), expires_at timestamptz
);
create table if not exists public.discord_chat_relay (
  id uuid primary key default gen_random_uuid(), guild_id text not null, discord_user_id text,
  discord_tag text, minecraft_username text, direction text not null, message text not null,
  created_at timestamptz not null default now()
);
create index if not exists discord_chat_relay_created_idx on public.discord_chat_relay(guild_id,created_at desc);
create table if not exists public.discord_security_incidents (
  id uuid primary key default gen_random_uuid(), guild_id text not null, incident_type text not null,
  actor_user_id text, details jsonb not null default '{}'::jsonb, severity text not null default 'INFO',
  created_at timestamptz not null default now()
);
create index if not exists discord_security_incidents_created_idx on public.discord_security_incidents(guild_id,created_at desc);
create table if not exists public.discord_dashboard_audit (
  id uuid primary key default gen_random_uuid(), guild_id text not null, actor_user_id text not null,
  action text not null, target_type text, target_id text, details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['discord_member_progress','discord_xp_transactions','discord_rewards','discord_reward_redemptions','discord_staff_applications','discord_staff_records','discord_event_registrations','discord_voice_rooms','discord_chat_relay','discord_security_incidents','discord_dashboard_audit'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;

-- Relay delivery markers used by the bot and Minecraft plugin poller.
alter table public.discord_chat_relay add column if not exists delivered_at timestamptz;
alter table public.discord_chat_relay add column if not exists discord_message_id text;
