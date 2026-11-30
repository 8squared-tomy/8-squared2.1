-- 0004: Telegram-based event registration.
--
-- The public registration form no longer asks for an email address. An
-- applicant now gives one full name, the phone number linked to Telegram, the
-- Telegram username, the university and an optional chess.com ELO rating.
--
-- `email` stays in the table for historical rows but becomes optional.

ALTER TABLE public.event_registrations ADD COLUMN IF NOT EXISTS telegram_username text;
ALTER TABLE public.event_registrations ADD COLUMN IF NOT EXISTS chess_com_elo integer;

ALTER TABLE public.event_registrations ALTER COLUMN email DROP NOT NULL;

ALTER TABLE public.event_registrations DROP CONSTRAINT IF EXISTS event_registrations_event_id_email_key;
ALTER TABLE public.event_registrations DROP CONSTRAINT IF EXISTS event_registrations_email_check;
ALTER TABLE public.event_registrations ADD CONSTRAINT event_registrations_email_check
  CHECK (email IS NULL OR (char_length(email) BETWEEN 5 AND 254 AND email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

ALTER TABLE public.event_registrations DROP CONSTRAINT IF EXISTS event_registrations_telegram_username_check;
ALTER TABLE public.event_registrations ADD CONSTRAINT event_registrations_telegram_username_check
  CHECK (telegram_username IS NULL OR telegram_username ~ '^[a-z0-9_]{4,32}$');

ALTER TABLE public.event_registrations DROP CONSTRAINT IF EXISTS event_registrations_chess_com_elo_check;
ALTER TABLE public.event_registrations ADD CONSTRAINT event_registrations_chess_com_elo_check
  CHECK (chess_com_elo IS NULL OR chess_com_elo BETWEEN 100 AND 3500);

-- One Telegram account per event replaces the old (event_id, email) rule.
CREATE UNIQUE INDEX IF NOT EXISTS event_registrations_event_telegram_key
  ON public.event_registrations (event_id, lower(telegram_username))
  WHERE telegram_username IS NOT NULL;

-- The phone number is now a Telegram contact that must survive even when the
-- applicant does not request accommodation, so the trigger no longer clears it.
CREATE OR REPLACE FUNCTION public.validate_event_accommodation() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.phone := NULLIF(btrim(COALESCE(NEW.phone, '')), '');
  IF NEW.needs_accommodation THEN
    NEW.residence := btrim(NEW.residence);
    NEW.bac_registration_number := btrim(NEW.bac_registration_number);
    IF NEW.residence IS NULL OR length(NEW.residence) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'INVALID_RESIDENCE'; END IF;
    IF NEW.bac_registration_number IS NULL OR NEW.bac_registration_number !~ '^[0-9]{1,30}$' THEN RAISE EXCEPTION 'INVALID_BAC_NUMBER'; END IF;
    IF NEW.phone IS NULL OR NEW.phone !~ '^\+?[0-9 ()-]{6,25}$' THEN RAISE EXCEPTION 'INVALID_TELEGRAM_PHONE'; END IF;
  ELSE
    NEW.residence := NULL;
    NEW.bac_registration_number := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_for_event_telegram(
  p_event_id uuid,
  p_full_name text,
  p_telegram_phone text,
  p_telegram_username text,
  p_university text,
  p_chess_com_elo integer,
  p_needs_accommodation boolean,
  p_residence text,
  p_bac_registration_number text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_capacity integer;
  v_taken integer;
  v_status text;
  v_username text;
  v_phone text;
BEGIN
  v_phone := btrim(COALESCE(p_telegram_phone, ''));
  v_username := lower(btrim(COALESCE(p_telegram_username, '')));
  IF v_username LIKE '@%' THEN v_username := substr(v_username, 2); END IF;

  IF p_full_name IS NULL OR length(btrim(p_full_name)) NOT BETWEEN 2 AND 100
     OR p_university IS NULL OR length(btrim(p_university)) NOT BETWEEN 2 AND 120
     OR p_needs_accommodation IS NULL THEN
    RAISE EXCEPTION 'INVALID_REGISTRATION';
  END IF;
  IF v_phone !~ '^\+?[0-9 ()-]{6,25}$' THEN RAISE EXCEPTION 'INVALID_TELEGRAM_PHONE'; END IF;
  IF v_username !~ '^[a-z0-9_]{4,32}$' THEN RAISE EXCEPTION 'INVALID_TELEGRAM_USERNAME'; END IF;
  IF p_chess_com_elo IS NOT NULL AND (p_chess_com_elo < 100 OR p_chess_com_elo > 3500) THEN
    RAISE EXCEPTION 'INVALID_ELO';
  END IF;

  PERFORM check_rate_limit('event_register', 20, interval '10 minutes');

  SELECT capacity INTO v_capacity FROM events
    WHERE id = p_event_id AND status = 'published' AND registration_open FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EVENT_UNAVAILABLE'; END IF;

  SELECT count(*) INTO v_taken FROM event_registrations
    WHERE event_id = p_event_id AND status = 'confirmed';
  v_status := CASE WHEN v_capacity IS NULL OR v_taken < v_capacity THEN 'confirmed' ELSE 'waitlisted' END;

  BEGIN
    INSERT INTO event_registrations (
      event_id, full_name, email, university, phone, telegram_username, chess_com_elo,
      status, needs_accommodation, residence, bac_registration_number
    ) VALUES (
      p_event_id, btrim(p_full_name), NULL, btrim(p_university), v_phone, v_username, p_chess_com_elo,
      v_status, p_needs_accommodation,
      NULLIF(btrim(COALESCE(p_residence, '')), ''),
      NULLIF(btrim(COALESCE(p_bac_registration_number, '')), '')
    );
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'ALREADY_REGISTERED';
  END;

  RETURN v_status;
END;
$$;

REVOKE ALL ON FUNCTION public.register_for_event_telegram(uuid,text,text,text,text,integer,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_for_event_telegram(uuid,text,text,text,text,integer,boolean,text,text) TO anon, authenticated, service_role;
