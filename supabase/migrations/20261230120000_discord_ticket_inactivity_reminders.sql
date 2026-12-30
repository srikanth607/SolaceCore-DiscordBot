alter table public.discord_tickets add column if not exists last_reminded_at timestamptz;
