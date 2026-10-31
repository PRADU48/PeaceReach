-- 20260602_fix_enum_casts_in_triggers.sql
-- Fix: Cast Postgres enum columns to text before passing to text-expecting functions
-- Affected triggers: sync_campaign_to_campaigns, sync_recipient_to_contacts, sync_smtp_to_provider

-- 1. Fix Campaign -> campaigns trigger (NEW.status is CampaignStatus enum)
CREATE OR REPLACE FUNCTION sync_campaign_to_campaigns()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  INSERT INTO campaigns (id, workspace_id, user_id, name, status, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."userId"), text_to_uuid(NEW."userId"), NEW.name, map_campaign_status(NEW.status::text), COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    status = EXCLUDED.status,
    updated_at = now();

  -- Step 1 is derived from the main campaign details
  INSERT INTO campaign_steps (id, campaign_id, step_number, delay_days, subject, body, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW.id), 1, 0, NEW.subject, NEW.message, now(), now())
  ON CONFLICT (campaign_id, step_number) DO UPDATE SET
    subject = EXCLUDED.subject,
    body = EXCLUDED.body,
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 2. Fix Recipient -> contacts trigger (NEW.status is RecipientStatus enum)
CREATE OR REPLACE FUNCTION sync_recipient_to_contacts()
RETURNS TRIGGER AS $$
DECLARE
  v_workspace_id uuid;
  v_first_name text;
  v_last_name text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  SELECT workspace_id INTO v_workspace_id FROM campaigns WHERE id = text_to_uuid(NEW."campaignId");
  IF v_workspace_id IS NULL THEN
    v_workspace_id := text_to_uuid(NEW.id); -- fallback to keep constraint
  END IF;
  
  v_first_name := SPLIT_PART(NEW.name, ' ', 1);
  v_last_name := SUBSTRING(NEW.name FROM POSITION(' ' IN NEW.name) + 1);

  INSERT INTO contacts (id, workspace_id, campaign_id, email, first_name, last_name, company, status, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), v_workspace_id, text_to_uuid(NEW."campaignId"), NEW.email, v_first_name, v_last_name, NEW.company, LOWER(NEW.status::text), COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (campaign_id, email) DO UPDATE SET
    first_name = EXCLUDED.first_name,
    last_name = EXCLUDED.last_name,
    company = EXCLUDED.company,
    status = EXCLUDED.status,
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 3. Fix SmtpAccount -> provider_accounts trigger (NEW.status may be SmtpAccountStatus enum)
CREATE OR REPLACE FUNCTION sync_smtp_to_provider()
RETURNS TRIGGER AS $$
DECLARE
  v_creds text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  v_creds := json_build_object(
    'host', NEW.host,
    'port', NEW.port,
    'secure', NEW.secure,
    'username', NEW.username,
    'encryptedPassword', NEW."encryptedPassword"
  )::text;

  INSERT INTO provider_accounts (id, workspace_id, user_id, provider, name, credentials, from_email, is_active, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."userId"), text_to_uuid(NEW."userId"), 'smtp', NEW.username || ' SMTP', v_creds, NEW."fromEmail", (NEW.status::text = 'ACTIVE'), COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (id) DO UPDATE SET
    credentials = EXCLUDED.credentials,
    from_email = EXCLUDED.from_email,
    is_active = EXCLUDED.is_active,
    updated_at = now();

  INSERT INTO email_accounts (id, workspace_id, provider_account_id, email, name, daily_limit, sending_window_start, sending_window_end, timezone, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."userId"), text_to_uuid(NEW.id), NEW."fromEmail", NEW.username, 200, '09:00', '17:00', 'UTC', COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = EXCLUDED.name,
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 4. Fix contacts -> Recipient reverse sync (UPPER needs text, NEW.status is already text in contacts table, but be safe)
CREATE OR REPLACE FUNCTION sync_contacts_to_old()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  UPDATE "Recipient"
  SET status = UPPER(NEW.status::text)::"RecipientStatus"
  WHERE id = NEW.id::text;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
