-- Atomically redeem a Minecraft-generated link code for a Discord account.
-- Existing website linking remains unchanged; this RPC is for the Discord bot only.
CREATE OR REPLACE FUNCTION public.solace_link_discord_account(
  p_code_hash text,
  p_discord_user_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  pending public.pending_link_codes%ROWTYPE;
  existing_player uuid;
  existing_discord text;
BEGIN
  IF p_code_hash IS NULL OR p_code_hash !~ '^[a-f0-9]{64}$'
     OR p_discord_user_id IS NULL OR p_discord_user_id !~ '^[0-9]{17,20}$' THEN
    RETURN jsonb_build_object('status', 'INVALID_INPUT');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('discord:' || p_discord_user_id, 0));

  SELECT * INTO pending
  FROM public.pending_link_codes
  WHERE code_hash = p_code_hash AND expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'INVALID_OR_EXPIRED');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('player:' || pending.player_uuid::text, 0));

  SELECT player_uuid INTO existing_player
  FROM public.linked_accounts
  WHERE discord_user_id = p_discord_user_id
  FOR UPDATE;

  IF FOUND AND existing_player <> pending.player_uuid THEN
    RETURN jsonb_build_object('status', 'DISCORD_ALREADY_LINKED');
  END IF;

  SELECT discord_user_id INTO existing_discord
  FROM public.linked_accounts
  WHERE player_uuid = pending.player_uuid
  FOR UPDATE;

  IF existing_discord IS NOT NULL AND existing_discord <> p_discord_user_id THEN
    RETURN jsonb_build_object('status', 'PLAYER_ALREADY_LINKED');
  END IF;

  DELETE FROM public.pending_link_codes WHERE code_hash = p_code_hash;

  INSERT INTO public.linked_accounts (player_uuid, player_name, discord_user_id, linked_at)
  VALUES (pending.player_uuid, pending.player_name, p_discord_user_id, now())
  ON CONFLICT (player_uuid) DO UPDATE
    SET player_name = EXCLUDED.player_name,
        discord_user_id = EXCLUDED.discord_user_id,
        linked_at = CASE
          WHEN public.linked_accounts.discord_user_id IS DISTINCT FROM EXCLUDED.discord_user_id
          THEN now() ELSE public.linked_accounts.linked_at END;

  INSERT INTO public.audit_log (action, details)
  VALUES ('discord.account.linked', jsonb_build_object(
    'discord_user_id', p_discord_user_id,
    'player_uuid', pending.player_uuid,
    'player_name', pending.player_name
  ));

  RETURN jsonb_build_object('status', 'LINKED', 'playerName', pending.player_name);
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'LINK_CONFLICT');
END;
$$;

REVOKE ALL ON FUNCTION public.solace_link_discord_account(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solace_link_discord_account(text, text) TO service_role;
