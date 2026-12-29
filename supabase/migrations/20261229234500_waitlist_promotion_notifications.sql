-- Track Discord DM delivery for automatic event waitlist promotions.
ALTER TABLE public.discord_event_registrations
  ADD COLUMN IF NOT EXISTS promotion_notified_at timestamptz;
CREATE INDEX IF NOT EXISTS discord_event_promotion_delivery_idx
  ON public.discord_event_registrations(promoted_at,promotion_notified_at)
  WHERE promoted_at IS NOT NULL AND promotion_notified_at IS NULL;
