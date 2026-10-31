CREATE OR REPLACE FUNCTION enforce_user_cap_200()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_count bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(200200);

  SELECT COUNT(*) INTO current_count FROM "User";

  IF current_count >= 200 THEN
    RAISE EXCEPTION 'User cap reached (200)';
  END IF;

  IF current_count + 1 >= 200 THEN
    INSERT INTO system_config (id, registration_mode, updated_at)
    VALUES (1, 'WAITLIST', now())
    ON CONFLICT (id) DO UPDATE
    SET registration_mode = 'WAITLIST',
        updated_at = now()
    WHERE system_config.registration_mode = 'OPEN';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_user_cap_500 ON "User";
DROP TRIGGER IF EXISTS trg_enforce_user_cap_200 ON "User";
CREATE TRIGGER trg_enforce_user_cap_200
BEFORE INSERT ON "User"
FOR EACH ROW
EXECUTE FUNCTION enforce_user_cap_200();
