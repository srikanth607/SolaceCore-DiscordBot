create table if not exists public.discord_dashboard_sessions (
  session_id text primary key,
  data jsonb not null,
  expires_at timestamptz not null
);
create index if not exists discord_dashboard_sessions_expiry_idx
  on public.discord_dashboard_sessions(expires_at);
alter table public.discord_dashboard_sessions enable row level security;
revoke all on public.discord_dashboard_sessions from anon, authenticated;
grant all on public.discord_dashboard_sessions to service_role;
