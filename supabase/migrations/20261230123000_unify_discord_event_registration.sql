-- Use the website's event registration table for Discord registrations too.
-- This keeps capacity, waitlists, attendance, player history and website counts in sync.
alter table public.event_registrations
  add column if not exists discord_user_id text,
  add column if not exists promoted_at timestamptz,
  add column if not exists promotion_notified_at timestamptz;

create unique index if not exists event_registrations_active_discord_user_uidx
  on public.event_registrations(event_id, discord_user_id)
  where discord_user_id is not null and status in ('REGISTERED','WAITLISTED');

create or replace function private.promote_event_waitlist(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_event public.server_events%rowtype;
  v_registered integer;
  v_slots integer;
  v_promoted jsonb;
begin
  select * into v_event from public.server_events where id=p_event_id for update;
  if not found or v_event.capacity is null or not v_event.waitlist_enabled then
    return '[]'::jsonb;
  end if;

  select count(*)::integer into v_registered
    from public.event_registrations
   where event_id=p_event_id and status in ('REGISTERED','ATTENDED');

  v_slots:=greatest(0,v_event.capacity-v_registered);
  if v_slots=0 then return '[]'::jsonb; end if;

  with next_up as (
    select id from public.event_registrations
     where event_id=p_event_id and status='WAITLISTED'
     order by registered_at asc,id asc
     for update skip locked
     limit v_slots
  ), promoted as (
    update public.event_registrations r
       set status='REGISTERED',
           attendance_status='NOT_CHECKED_IN',
           checked_in_at=null,
           updated_at=now(),
           promoted_at=now(),
           promotion_notified_at=null
      from next_up n
     where r.id=n.id
    returning r.id,r.player_uuid,r.player_name,r.discord_user_id
  )
  select coalesce(jsonb_agg(to_jsonb(promoted) order by player_name),'[]'::jsonb)
    into v_promoted from promoted;

  return v_promoted;
end;
$function$;

create or replace function private.register_discord_event_entry(
  p_event_id uuid,
  p_discord_user_id text,
  p_player_uuid uuid,
  p_player_name text,
  p_discord_username text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_event public.server_events%rowtype;
  v_existing public.event_registrations%rowtype;
  v_entry public.event_registrations%rowtype;
  v_registered integer;
  v_status text;
  v_position integer;
begin
  if p_discord_user_id is null or length(trim(p_discord_user_id))<5
     or p_player_name is null or length(trim(p_player_name))<3 then
    return jsonb_build_object('result','INVALID_PLAYER');
  end if;

  select * into v_event from public.server_events where id=p_event_id for update;
  if not found then return jsonb_build_object('result','NOT_FOUND'); end if;
  if not v_event.registration_required then return jsonb_build_object('result','REGISTRATION_DISABLED'); end if;
  if v_event.status not in ('SCHEDULED','LIVE') or v_event.ends_at<=now() then
    return jsonb_build_object('result','CLOSED');
  end if;

  select * into v_existing
    from public.event_registrations
   where event_id=p_event_id
     and (discord_user_id=p_discord_user_id
       or (p_player_uuid is not null and player_uuid=p_player_uuid)
       or lower(player_name)=lower(trim(p_player_name)))
   order by case when discord_user_id=p_discord_user_id then 0
                 when p_player_uuid is not null and player_uuid=p_player_uuid then 1
                 else 2 end
   limit 1
   for update;

  if found and v_existing.status in ('REGISTERED','WAITLISTED') then
    return jsonb_build_object('result','ALREADY_REGISTERED','registration',to_jsonb(v_existing));
  end if;

  select count(*)::integer into v_registered
    from public.event_registrations
   where event_id=p_event_id and status in ('REGISTERED','ATTENDED');

  if v_event.capacity is not null and v_registered>=v_event.capacity then
    if not v_event.waitlist_enabled then return jsonb_build_object('result','FULL'); end if;
    v_status:='WAITLISTED';
  else
    v_status:='REGISTERED';
  end if;

  if v_existing.id is not null then
    update public.event_registrations
       set player_uuid=p_player_uuid,
           player_name=trim(p_player_name),
           discord_user_id=p_discord_user_id,
           discord_username=left(coalesce(p_discord_username,''),80),
           cancel_token_hash=null,
           status=v_status,
           attendance_status='NOT_CHECKED_IN',
           checked_in_at=null,
           registered_at=now(),
           updated_at=now(),
           promoted_at=null,
           promotion_notified_at=null
     where id=v_existing.id
    returning * into v_entry;
  else
    insert into public.event_registrations(
      event_id,player_uuid,player_name,discord_user_id,discord_username,
      cancel_token_hash,status,attendance_status,registered_at,updated_at
    ) values (
      p_event_id,p_player_uuid,trim(p_player_name),p_discord_user_id,
      left(coalesce(p_discord_username,''),80),null,v_status,
      'NOT_CHECKED_IN',now(),now()
    ) returning * into v_entry;
  end if;

  if v_status='WAITLISTED' then
    select count(*)::integer into v_position
      from public.event_registrations
     where event_id=p_event_id and status='WAITLISTED'
       and (registered_at,id)<=(v_entry.registered_at,v_entry.id);
  else
    v_position:=null;
  end if;

  return jsonb_build_object('result',v_status,'registration',to_jsonb(v_entry),'queue_position',v_position);
end;
$function$;

create or replace function private.cancel_discord_event_entry(
  p_event_id uuid,
  p_discord_user_id text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_event public.server_events%rowtype;
  v_entry public.event_registrations%rowtype;
  v_promoted jsonb;
begin
  select * into v_event from public.server_events where id=p_event_id for update;
  if not found then return jsonb_build_object('result','NOT_FOUND'); end if;

  update public.event_registrations
     set status='CANCELLED',
         attendance_status='NOT_CHECKED_IN',
         checked_in_at=null,
         updated_at=now()
   where event_id=p_event_id
     and discord_user_id=p_discord_user_id
     and status in ('REGISTERED','WAITLISTED')
  returning * into v_entry;

  if not found then return jsonb_build_object('result','NOT_FOUND'); end if;
  v_promoted:=private.promote_event_waitlist(p_event_id);
  return jsonb_build_object('result','CANCELLED','registration',to_jsonb(v_entry),'promoted',v_promoted);
end;
$function$;

create or replace function public.register_discord_event_entry(
  p_event_id uuid,p_discord_user_id text,p_player_uuid uuid,p_player_name text,p_discord_username text
)
returns jsonb language sql set search_path to ''
as $function$
  select private.register_discord_event_entry(p_event_id,p_discord_user_id,p_player_uuid,p_player_name,p_discord_username);
$function$;

create or replace function public.cancel_discord_event_entry(p_event_id uuid,p_discord_user_id text)
returns jsonb language sql set search_path to ''
as $function$
  select private.cancel_discord_event_entry(p_event_id,p_discord_user_id);
$function$;

revoke all on function private.register_discord_event_entry(uuid,text,uuid,text,text) from public,anon,authenticated;
revoke all on function private.cancel_discord_event_entry(uuid,text) from public,anon,authenticated;
revoke all on function public.register_discord_event_entry(uuid,text,uuid,text,text) from public,anon,authenticated;
revoke all on function public.cancel_discord_event_entry(uuid,text) from public,anon,authenticated;
grant execute on function public.register_discord_event_entry(uuid,text,uuid,text,text) to service_role;
grant execute on function public.cancel_discord_event_entry(uuid,text) to service_role;

-- Clear old promotion markers when a cancelled registration is made active again.
create or replace function public.reset_event_registration_promotion_markers()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.status in ('REGISTERED','WAITLISTED')
     and (tg_op='INSERT' or old.status='CANCELLED') then
    new.promoted_at:=null;
    new.promotion_notified_at:=null;
  end if;
  return new;
end;
$function$;

drop trigger if exists event_registration_reset_promotion_markers on public.event_registrations;
create trigger event_registration_reset_promotion_markers
before insert or update of status on public.event_registrations
for each row execute function public.reset_event_registration_promotion_markers();

revoke all on function public.reset_event_registration_promotion_markers() from public,anon,authenticated;
