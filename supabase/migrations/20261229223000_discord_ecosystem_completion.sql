-- SolaceCore Discord ecosystem completion. Additive and safe to re-run.
-- Existing player, event and Discord records are preserved.

-- Atomic event registration and waitlist.
ALTER TABLE public.discord_event_registrations
  ADD COLUMN IF NOT EXISTS waitlist_position integer,
  ADD COLUMN IF NOT EXISTS promoted_at timestamptz;

CREATE INDEX IF NOT EXISTS discord_event_waitlist_idx
  ON public.discord_event_registrations(event_id, status, created_at);

CREATE OR REPLACE FUNCTION public.solace_register_discord_event(
  p_event_id uuid, p_discord_user_id text, p_minecraft_username text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE ev public.server_events%ROWTYPE;
DECLARE registered_count integer;
DECLARE wait_count integer;
DECLARE new_status text;
DECLARE new_id uuid;
DECLARE new_position integer;
BEGIN
  SELECT * INTO ev FROM public.server_events WHERE id=p_event_id FOR UPDATE;
  IF NOT FOUND OR upper(ev.status) NOT IN ('SCHEDULED','LIVE') THEN
    RAISE EXCEPTION 'EVENT_UNAVAILABLE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.discord_event_registrations
             WHERE event_id=p_event_id AND discord_user_id=p_discord_user_id) THEN
    RAISE EXCEPTION 'ALREADY_REGISTERED';
  END IF;
  SELECT count(*) INTO registered_count FROM public.discord_event_registrations
    WHERE event_id=p_event_id AND status IN ('REGISTERED','CHECKED_IN');
  IF ev.capacity IS NOT NULL AND registered_count >= ev.capacity THEN
    IF NOT COALESCE(ev.waitlist_enabled,false) THEN RAISE EXCEPTION 'EVENT_FULL'; END IF;
    SELECT count(*)+1 INTO wait_count FROM public.discord_event_registrations
      WHERE event_id=p_event_id AND status='WAITLIST';
    new_status := 'WAITLIST'; new_position := wait_count;
  ELSE
    new_status := 'REGISTERED'; new_position := NULL;
  END IF;
  INSERT INTO public.discord_event_registrations(event_id,discord_user_id,minecraft_username,status,waitlist_position)
    VALUES(p_event_id,p_discord_user_id,p_minecraft_username,new_status,new_position)
    RETURNING id INTO new_id;
  RETURN jsonb_build_object('id',new_id,'status',new_status,'waitlist_position',new_position);
END $$;

CREATE OR REPLACE FUNCTION public.solace_promote_event_waitlist(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE ev public.server_events%ROWTYPE;
DECLARE registered_count integer;
DECLARE candidate public.discord_event_registrations%ROWTYPE;
BEGIN
  SELECT * INTO ev FROM public.server_events WHERE id=p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT_NOT_FOUND'; END IF;
  SELECT count(*) INTO registered_count FROM public.discord_event_registrations
    WHERE event_id=p_event_id AND status IN ('REGISTERED','CHECKED_IN');
  IF ev.capacity IS NOT NULL AND registered_count >= ev.capacity THEN
    RETURN jsonb_build_object('promoted',false,'reason','FULL');
  END IF;
  SELECT * INTO candidate FROM public.discord_event_registrations
    WHERE event_id=p_event_id AND status='WAITLIST'
    ORDER BY waitlist_position NULLS LAST, created_at, id
    LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN jsonb_build_object('promoted',false,'reason','EMPTY'); END IF;
  UPDATE public.discord_event_registrations
    SET status='REGISTERED', promoted_at=now(), waitlist_position=NULL
    WHERE id=candidate.id;
  UPDATE public.discord_event_registrations
    SET waitlist_position=waitlist_position-1
    WHERE event_id=p_event_id AND status='WAITLIST' AND waitlist_position>candidate.waitlist_position;
  RETURN jsonb_build_object('promoted',true,'id',candidate.id,
    'discord_user_id',candidate.discord_user_id,'minecraft_username',candidate.minecraft_username);
END $$;

-- XP rewards: redemption is charged exactly once under row locks; rejection refunds it.
ALTER TABLE public.discord_reward_redemptions
  ADD COLUMN IF NOT EXISTS reviewed_note text,
  ADD COLUMN IF NOT EXISTS xp_charged bigint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS discord_reward_redemptions_review_idx
  ON public.discord_reward_redemptions(guild_id,status,created_at DESC);

CREATE OR REPLACE FUNCTION public.solace_redeem_discord_reward(
  p_reward_id uuid, p_guild_id text, p_discord_user_id text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE reward public.discord_rewards%ROWTYPE;
DECLARE progress public.discord_member_progress%ROWTYPE;
DECLARE redemption_id uuid;
BEGIN
  SELECT * INTO reward FROM public.discord_rewards
    WHERE id=p_reward_id AND guild_id=p_guild_id AND enabled=true FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_UNAVAILABLE'; END IF;
  SELECT * INTO progress FROM public.discord_member_progress
    WHERE guild_id=p_guild_id AND discord_user_id=p_discord_user_id FOR UPDATE;
  IF NOT FOUND OR progress.xp < reward.cost_xp THEN RAISE EXCEPTION 'NOT_ENOUGH_XP'; END IF;
  UPDATE public.discord_member_progress SET xp=xp-reward.cost_xp, updated_at=now()
    WHERE guild_id=p_guild_id AND discord_user_id=p_discord_user_id;
  INSERT INTO public.discord_reward_redemptions(reward_id,guild_id,discord_user_id,status,xp_charged)
    VALUES(p_reward_id,p_guild_id,p_discord_user_id,'PENDING',reward.cost_xp)
    RETURNING id INTO redemption_id;
  INSERT INTO public.discord_xp_transactions(guild_id,discord_user_id,amount,reason)
    VALUES(p_guild_id,p_discord_user_id,-reward.cost_xp,'reward_redemption:'||redemption_id::text);
  RETURN jsonb_build_object('id',redemption_id,'reward',reward.name,'cost_xp',reward.cost_xp,'status','PENDING');
END $$;

CREATE OR REPLACE FUNCTION public.solace_review_discord_reward(
  p_redemption_id uuid, p_reviewer text, p_approve boolean, p_note text DEFAULT ''
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE redemption public.discord_reward_redemptions%ROWTYPE;
BEGIN
  SELECT * INTO redemption FROM public.discord_reward_redemptions
    WHERE id=p_redemption_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REDEMPTION_NOT_FOUND'; END IF;
  IF redemption.status <> 'PENDING' THEN RAISE EXCEPTION 'ALREADY_REVIEWED'; END IF;
  IF p_approve THEN
    UPDATE public.discord_reward_redemptions SET status='APPROVED',reviewed_by=p_reviewer,
      reviewed_at=now(),reviewed_note=left(COALESCE(p_note,''),1000) WHERE id=p_redemption_id;
  ELSE
    UPDATE public.discord_member_progress SET xp=xp+redemption.xp_charged,updated_at=now()
      WHERE guild_id=redemption.guild_id AND discord_user_id=redemption.discord_user_id;
    INSERT INTO public.discord_xp_transactions(guild_id,discord_user_id,amount,reason)
      VALUES(redemption.guild_id,redemption.discord_user_id,redemption.xp_charged,'reward_refund:'||p_redemption_id::text);
    UPDATE public.discord_reward_redemptions SET status='REJECTED',reviewed_by=p_reviewer,
      reviewed_at=now(),reviewed_note=left(COALESCE(p_note,''),1000) WHERE id=p_redemption_id;
  END IF;
  RETURN jsonb_build_object('id',p_redemption_id,'status',CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END,
    'guild_id',redemption.guild_id,'discord_user_id',redemption.discord_user_id,'reward_id',redemption.reward_id);
END $$;

-- Event brackets and individual match results.
CREATE TABLE IF NOT EXISTS public.discord_event_brackets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.server_events(id) ON DELETE CASCADE,
  guild_id text NOT NULL,
  name text NOT NULL,
  format text NOT NULL DEFAULT 'SINGLE_ELIMINATION' CHECK(format IN ('SINGLE_ELIMINATION')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','COMPLETED','CANCELLED')),
  champion_discord_user_id text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS discord_event_brackets_event_idx
  ON public.discord_event_brackets(event_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.discord_event_bracket_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bracket_id uuid NOT NULL REFERENCES public.discord_event_brackets(id) ON DELETE CASCADE,
  round_number integer NOT NULL CHECK(round_number BETWEEN 1 AND 16),
  match_number integer NOT NULL CHECK(match_number BETWEEN 1 AND 1024),
  participant_a text,
  participant_b text,
  winner_discord_user_id text,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','BYE','EMPTY')),
  result_note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bracket_id,round_number,match_number)
);
CREATE INDEX IF NOT EXISTS discord_event_bracket_matches_bracket_idx
  ON public.discord_event_bracket_matches(bracket_id,round_number,match_number);
ALTER TABLE public.event_results
  ADD COLUMN IF NOT EXISTS discord_user_id text,
  ADD COLUMN IF NOT EXISTS bracket_match_id uuid REFERENCES public.discord_event_bracket_matches(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.solace_propagate_bracket_match(p_match_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE m public.discord_event_bracket_matches%ROWTYPE;
DECLARE next_id uuid;
DECLARE champion_name text;
DECLARE sibling public.discord_event_bracket_matches%ROWTYPE;
DECLARE next_match public.discord_event_bracket_matches%ROWTYPE;
DECLARE sibling_number integer;
DECLARE next_round integer;
DECLARE next_number integer;
DECLARE occupied integer;
DECLARE next_count integer;
DECLARE bracket public.discord_event_brackets%ROWTYPE;
BEGIN
  SELECT * INTO m FROM public.discord_event_bracket_matches WHERE id=p_match_id;
  IF NOT FOUND THEN RETURN; END IF;
  next_round := m.round_number+1;
  next_number := (m.match_number+1)/2;
  SELECT * INTO next_match FROM public.discord_event_bracket_matches
    WHERE bracket_id=m.bracket_id AND round_number=next_round AND match_number=next_number FOR UPDATE;
  IF NOT FOUND THEN
    IF m.winner_discord_user_id IS NOT NULL THEN
      UPDATE public.discord_event_brackets SET status='COMPLETED',
        champion_discord_user_id=m.winner_discord_user_id,completed_at=now()
        WHERE id=m.bracket_id;
      SELECT COALESCE(r.minecraft_username, m.winner_discord_user_id) INTO champion_name
        FROM public.discord_event_brackets b
        LEFT JOIN public.discord_event_registrations r
          ON r.event_id=b.event_id AND r.discord_user_id=m.winner_discord_user_id
        WHERE b.id=m.bracket_id;
      INSERT INTO public.event_results(event_id,discord_user_id,bracket_match_id,player_name,placement,notes)
        SELECT event_id,m.winner_discord_user_id,m.id,champion_name,1,'Single-elimination bracket champion'
        FROM public.discord_event_brackets WHERE id=m.bracket_id
        ON CONFLICT(event_id,placement) DO UPDATE SET
          discord_user_id=EXCLUDED.discord_user_id,bracket_match_id=EXCLUDED.bracket_match_id,
          player_name=EXCLUDED.player_name,notes=EXCLUDED.notes;
    END IF;
    RETURN;
  END IF;
  next_id := next_match.id;
  IF m.match_number % 2 = 1 THEN
    UPDATE public.discord_event_bracket_matches SET participant_a=m.winner_discord_user_id,updated_at=now() WHERE id=next_id;
  ELSE
    UPDATE public.discord_event_bracket_matches SET participant_b=m.winner_discord_user_id,updated_at=now() WHERE id=next_id;
  END IF;
  sibling_number := CASE WHEN m.match_number % 2 = 1 THEN m.match_number+1 ELSE m.match_number-1 END;
  SELECT * INTO sibling FROM public.discord_event_bracket_matches
    WHERE bracket_id=m.bracket_id AND round_number=m.round_number AND match_number=sibling_number;
  SELECT count(*) INTO next_count FROM public.discord_event_bracket_matches
    WHERE bracket_id=m.bracket_id AND round_number=m.round_number AND match_number IN (m.match_number,sibling_number)
      AND status IN ('COMPLETED','BYE','EMPTY');
  IF next_count < 2 THEN RETURN; END IF;
  SELECT * INTO next_match FROM public.discord_event_bracket_matches WHERE id=next_id FOR UPDATE;
  occupied := (CASE WHEN next_match.participant_a IS NULL THEN 0 ELSE 1 END)
            + (CASE WHEN next_match.participant_b IS NULL THEN 0 ELSE 1 END);
  IF occupied=1 THEN
    UPDATE public.discord_event_bracket_matches SET status='BYE',
      winner_discord_user_id=COALESCE(participant_a,participant_b),updated_at=now()
      WHERE id=next_match.id;
    PERFORM public.solace_propagate_bracket_match(next_match.id);
  ELSIF occupied=0 THEN
    UPDATE public.discord_event_bracket_matches SET status='EMPTY',updated_at=now() WHERE id=next_match.id;
    PERFORM public.solace_propagate_bracket_match(next_match.id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.solace_record_bracket_winner(
  p_match_id uuid, p_winner_discord_user_id text, p_note text DEFAULT ''
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE m public.discord_event_bracket_matches%ROWTYPE;
BEGIN
  SELECT * INTO m FROM public.discord_event_bracket_matches WHERE id=p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MATCH_NOT_FOUND'; END IF;
  IF m.status <> 'PENDING' THEN RAISE EXCEPTION 'MATCH_NOT_PENDING'; END IF;
  IF p_winner_discord_user_id IS NULL OR p_winner_discord_user_id NOT IN (m.participant_a,m.participant_b) THEN
    RAISE EXCEPTION 'WINNER_NOT_IN_MATCH';
  END IF;
  UPDATE public.discord_event_bracket_matches SET winner_discord_user_id=p_winner_discord_user_id,
    status='COMPLETED',result_note=left(COALESCE(p_note,''),1000),updated_at=now()
    WHERE id=p_match_id;
  PERFORM public.solace_propagate_bracket_match(p_match_id);
  RETURN jsonb_build_object('match_id',p_match_id,'winner_discord_user_id',p_winner_discord_user_id,'status','COMPLETED');
END $$;

-- Initialised bracket byes/empty slots are propagated through the same safe routine.
-- Staff interviews and leave workflow have their own records instead of overloading free-form notes.
CREATE TABLE IF NOT EXISTS public.discord_staff_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  application_id uuid REFERENCES public.discord_staff_applications(id) ON DELETE SET NULL,
  candidate_discord_user_id text NOT NULL,
  interviewer_discord_user_id text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  channel_id text,
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK(status IN ('SCHEDULED','COMPLETED','CANCELLED','NO_SHOW')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS discord_staff_interviews_schedule_idx
  ON public.discord_staff_interviews(guild_id,status,scheduled_at);
CREATE TABLE IF NOT EXISTS public.discord_staff_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  discord_user_id text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','DECLINED','COMPLETED')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS discord_staff_leave_idx
  ON public.discord_staff_leave_requests(guild_id,status,starts_at);

-- Plugin-fed online presence, isolated from the website's existing player data.
CREATE TABLE IF NOT EXISTS public.minecraft_presence (
  player_uuid uuid PRIMARY KEY,
  player_name text NOT NULL,
  online boolean NOT NULL DEFAULT false,
  world_name text,
  joined_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS minecraft_presence_online_idx
  ON public.minecraft_presence(online,last_seen_at DESC);

-- Lock down direct access; trusted bot/dashboard/plugin use the service role only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['discord_event_brackets','discord_event_bracket_matches','discord_staff_interviews','discord_staff_leave_requests','minecraft_presence'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.solace_register_discord_event(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.solace_promote_event_waitlist(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.solace_redeem_discord_reward(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.solace_review_discord_reward(uuid,text,boolean,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.solace_propagate_bracket_match(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.solace_record_bracket_winner(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solace_register_discord_event(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.solace_promote_event_waitlist(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.solace_redeem_discord_reward(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.solace_review_discord_reward(uuid,text,boolean,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.solace_propagate_bracket_match(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.solace_record_bracket_winner(uuid,text,text) TO service_role;
