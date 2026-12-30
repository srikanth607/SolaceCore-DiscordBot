alter table public.discord_staff_applications
  add column if not exists application_channel_id text,
  add column if not exists current_question integer not null default 0;
create index if not exists discord_staff_applications_channel_idx
  on public.discord_staff_applications(application_channel_id)
  where application_channel_id is not null;
