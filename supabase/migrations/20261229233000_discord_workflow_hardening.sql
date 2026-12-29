-- Hardening for Discord reward role delivery and bracket winner validation.
ALTER TABLE public.discord_reward_redemptions
  ADD COLUMN IF NOT EXISTS role_granted_at timestamptz,
  ADD COLUMN IF NOT EXISTS role_grant_error text;
CREATE INDEX IF NOT EXISTS discord_reward_role_delivery_idx
  ON public.discord_reward_redemptions(status,role_granted_at,created_at)
  WHERE status='APPROVED' AND role_granted_at IS NULL;

CREATE OR REPLACE FUNCTION public.solace_record_bracket_winner(
  p_match_id uuid, p_winner_discord_user_id text, p_note text DEFAULT ''
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE m public.discord_event_bracket_matches%ROWTYPE;
BEGIN
  SELECT * INTO m FROM public.discord_event_bracket_matches WHERE id=p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MATCH_NOT_FOUND'; END IF;
  IF m.status <> 'PENDING' THEN RAISE EXCEPTION 'MATCH_NOT_PENDING'; END IF;
  IF p_winner_discord_user_id IS NULL OR
     (p_winner_discord_user_id <> m.participant_a AND
       (m.participant_b IS NULL OR p_winner_discord_user_id <> m.participant_b)) THEN
    RAISE EXCEPTION 'WINNER_NOT_IN_MATCH';
  END IF;
  UPDATE public.discord_event_bracket_matches SET winner_discord_user_id=p_winner_discord_user_id,
    status='COMPLETED',result_note=left(COALESCE(p_note,''),1000),updated_at=now()
    WHERE id=p_match_id;
  PERFORM public.solace_propagate_bracket_match(p_match_id);
  RETURN jsonb_build_object('match_id',p_match_id,'winner_discord_user_id',p_winner_discord_user_id,'status','COMPLETED');
END $$;
