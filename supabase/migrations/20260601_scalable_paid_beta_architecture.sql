-- 20260601_scalable_paid_beta_architecture.sql
-- Additive migrations to support scalable paid beta gating and batch queue dispatch

-- 0. Create text_to_uuid utility function
CREATE OR REPLACE FUNCTION text_to_uuid(t text)
RETURNS uuid AS $$
BEGIN
  IF t IS NULL THEN
    RETURN NULL;
  END IF;
  IF t ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN t::uuid;
  ELSE
    -- Deterministically generate a UUID from md5 hash
    RETURN CAST(md5(t) AS uuid);
  END IF;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 1. Create beta_access table
CREATE TABLE IF NOT EXISTS beta_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  plan_type text NOT NULL CHECK (plan_type IN ('lite', 'starter')),
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted', 'waitlisted', 'rejected', 'cancelled')),
  accepted_at timestamptz,
  waitlisted_at timestamptz,
  manual_250_daily_limit_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT beta_access_user_workspace_unique UNIQUE (user_id, workspace_id)
);

-- 2. Create workspace_usage_daily table
CREATE TABLE IF NOT EXISTS workspace_usage_daily (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  date date NOT NULL DEFAULT CURRENT_DATE,
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  plan_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, date)
);

-- 3. Add required fields to email_jobs
ALTER TABLE email_jobs ADD COLUMN IF NOT EXISTS lock_token text;
ALTER TABLE email_jobs ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 3;
ALTER TABLE email_jobs ADD COLUMN IF NOT EXISTS skip_reason text;
ALTER TABLE email_jobs ADD COLUMN IF NOT EXISTS idempotency_key text;

-- Add constraints
ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_workspace_campaign_contact_step_key;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_workspace_campaign_contact_step_key UNIQUE (workspace_id, campaign_id, contact_id, campaign_step_id);

ALTER TABLE email_jobs DROP CONSTRAINT IF EXISTS email_jobs_idempotency_key_key;
ALTER TABLE email_jobs ADD CONSTRAINT email_jobs_idempotency_key_key UNIQUE (idempotency_key);

-- 4. Create performance indexes
CREATE INDEX IF NOT EXISTS email_jobs_workspace_created_at_idx ON email_jobs (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS email_jobs_email_account_send_at_idx ON email_jobs (email_account_id, send_at);
CREATE INDEX IF NOT EXISTS email_jobs_campaign_contact_idx ON email_jobs (campaign_id, contact_id);
CREATE INDEX IF NOT EXISTS suppression_list_email_workspace_idx ON suppression_list (email, workspace_id);
CREATE INDEX IF NOT EXISTS email_events_job_contact_campaign_idx ON email_events (job_id, contact_id, campaign_id);
CREATE INDEX IF NOT EXISTS workspace_usage_daily_workspace_date_idx ON workspace_usage_daily (workspace_id, date);
CREATE INDEX IF NOT EXISTS beta_access_status_plan_type_idx ON beta_access (status, plan_type);

-- 5. Enable Row Level Security (RLS) on new tables
ALTER TABLE beta_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_usage_daily ENABLE ROW LEVEL SECURITY;

-- RLS policies
DROP POLICY IF EXISTS beta_access_user_policy ON beta_access;
CREATE POLICY beta_access_user_policy ON beta_access
  FOR ALL USING (user_id = auth.uid());

DROP POLICY IF EXISTS workspace_usage_daily_policy ON workspace_usage_daily;
CREATE POLICY workspace_usage_daily_policy ON workspace_usage_daily
  FOR ALL USING (
    workspace_id IN (
      SELECT id FROM workspaces WHERE owner_id = auth.uid()
    )
  );

-- 6. Helper functions for mapping campaign status
CREATE OR REPLACE FUNCTION map_campaign_status(status_str text)
RETURNS text AS $$
BEGIN
  RETURN CASE LOWER(status_str)
    WHEN 'draft' THEN 'draft'
    WHEN 'scheduled' THEN 'scheduled'
    WHEN 'running' THEN 'sending'
    WHEN 'completed' THEN 'completed'
    WHEN 'failed' THEN 'completed'
    ELSE 'draft'
  END;
END;
$$ LANGUAGE plpgsql;

-- 7. Bidirectional Sync Trigger Functions & Triggers

-- Sync User -> users
CREATE OR REPLACE FUNCTION sync_user_to_users()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  INSERT INTO users (id, email, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), NEW.email, COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    updated_at = now();

  INSERT INTO workspaces (id, name, owner_id, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), SPLIT_PART(NEW.email, '@', 1) || '''s Workspace', text_to_uuid(NEW.id), now(), now())
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_user_to_users ON "User";
CREATE TRIGGER trigger_sync_user_to_users
AFTER INSERT OR UPDATE ON "User"
FOR EACH ROW
EXECUTE FUNCTION sync_user_to_users();

-- Sync User delete
CREATE OR REPLACE FUNCTION sync_user_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM users WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_user_delete ON "User";
CREATE TRIGGER trigger_sync_user_delete
AFTER DELETE ON "User"
FOR EACH ROW
EXECUTE FUNCTION sync_user_delete();


-- Sync SmtpAccount -> provider_accounts / email_accounts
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
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."userId"), text_to_uuid(NEW."userId"), 'smtp', NEW.username || ' SMTP', v_creds, NEW."fromEmail", (NEW.status = 'ACTIVE'), COALESCE(NEW."createdAt", now()), now())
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

DROP TRIGGER IF EXISTS trigger_sync_smtp_to_provider ON "SmtpAccount";
CREATE TRIGGER trigger_sync_smtp_to_provider
AFTER INSERT OR UPDATE ON "SmtpAccount"
FOR EACH ROW
EXECUTE FUNCTION sync_smtp_to_provider();

-- Sync SmtpAccount delete
CREATE OR REPLACE FUNCTION sync_smtp_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM provider_accounts WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_smtp_delete ON "SmtpAccount";
CREATE TRIGGER trigger_sync_smtp_delete
AFTER DELETE ON "SmtpAccount"
FOR EACH ROW
EXECUTE FUNCTION sync_smtp_delete();


-- Sync Campaign -> campaigns / campaign_steps (step 1)
CREATE OR REPLACE FUNCTION sync_campaign_to_campaigns()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  INSERT INTO campaigns (id, workspace_id, user_id, name, status, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."userId"), text_to_uuid(NEW."userId"), NEW.name, map_campaign_status(NEW.status), COALESCE(NEW."createdAt", now()), now())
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

DROP TRIGGER IF EXISTS trigger_sync_campaign_to_campaigns ON "Campaign";
CREATE TRIGGER trigger_sync_campaign_to_campaigns
AFTER INSERT OR UPDATE ON "Campaign"
FOR EACH ROW
EXECUTE FUNCTION sync_campaign_to_campaigns();

-- Sync Campaign delete
CREATE OR REPLACE FUNCTION sync_campaign_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM campaigns WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_campaign_delete ON "Campaign";
CREATE TRIGGER trigger_sync_campaign_delete
AFTER DELETE ON "Campaign"
FOR EACH ROW
EXECUTE FUNCTION sync_campaign_delete();


-- Sync FollowUp -> campaign_steps (step 2, 3, etc.)
CREATE OR REPLACE FUNCTION sync_followup_to_steps()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  INSERT INTO campaign_steps (id, campaign_id, step_number, delay_days, subject, body, created_at, updated_at)
  VALUES (text_to_uuid(NEW.id), text_to_uuid(NEW."campaignId"), NEW.step, NEW."delayDays", NEW.subject, NEW.message, now(), now())
  ON CONFLICT (campaign_id, step_number) DO UPDATE SET
    delay_days = EXCLUDED.delay_days,
    subject = EXCLUDED.subject,
    body = EXCLUDED.body,
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_followup_to_steps ON "FollowUp";
CREATE TRIGGER trigger_sync_followup_to_steps
AFTER INSERT OR UPDATE ON "FollowUp"
FOR EACH ROW
EXECUTE FUNCTION sync_followup_to_steps();

-- Sync FollowUp delete
CREATE OR REPLACE FUNCTION sync_followup_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM campaign_steps WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_followup_delete ON "FollowUp";
CREATE TRIGGER trigger_sync_followup_delete
AFTER DELETE ON "FollowUp"
FOR EACH ROW
EXECUTE FUNCTION sync_followup_delete();


-- Sync Recipient -> contacts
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
  VALUES (text_to_uuid(NEW.id), v_workspace_id, text_to_uuid(NEW."campaignId"), NEW.email, v_first_name, v_last_name, NEW.company, LOWER(NEW.status), COALESCE(NEW."createdAt", now()), now())
  ON CONFLICT (campaign_id, email) DO UPDATE SET
    first_name = EXCLUDED.first_name,
    last_name = EXCLUDED.last_name,
    company = EXCLUDED.company,
    status = EXCLUDED.status,
    updated_at = now();

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_recipient_to_contacts ON "Recipient";
CREATE TRIGGER trigger_sync_recipient_to_contacts
AFTER INSERT OR UPDATE ON "Recipient"
FOR EACH ROW
EXECUTE FUNCTION sync_recipient_to_contacts();

-- Sync Recipient delete
CREATE OR REPLACE FUNCTION sync_recipient_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM contacts WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_recipient_delete ON "Recipient";
CREATE TRIGGER trigger_sync_recipient_delete
AFTER DELETE ON "Recipient"
FOR EACH ROW
EXECUTE FUNCTION sync_recipient_delete();


-- Sync email_jobs (new) -> EmailJob (old)
CREATE OR REPLACE FUNCTION sync_email_jobs_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_step_number int;
  v_subject text;
  v_body text;
  v_old_status text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  SELECT step_number, subject, body INTO v_step_number, v_subject, v_body
  FROM campaign_steps
  WHERE id = NEW.campaign_step_id;

  v_old_status := CASE NEW.status
    WHEN 'pending' THEN 'PENDING'
    WHEN 'scheduled' THEN 'PENDING'
    WHEN 'sending' THEN 'PROCESSING'
    WHEN 'sent' THEN 'SENT'
    WHEN 'failed' THEN 'FAILED'
    WHEN 'bounced' THEN 'FAILED'
    WHEN 'skipped' THEN 'CANCELED'
    WHEN 'cancelled' THEN 'CANCELED'
    ELSE 'PENDING'
  END;

  INSERT INTO "EmailJob" (
    id, "userId", "campaignId", "recipientId", step, "subjectSnapshot", "messageSnapshot", "sendAt", status, attempts, "sentAt", "providerId", error, "createdAt", "updatedAt"
  ) VALUES (
    NEW.id::text,
    NEW.user_id::text,
    NEW.campaign_id::text,
    NEW.contact_id::text,
    COALESCE(v_step_number, 1),
    COALESCE(v_subject, ''),
    COALESCE(v_body, ''),
    NEW.send_at,
    v_old_status,
    NEW.attempt_count,
    CASE WHEN NEW.status = 'sent' THEN NEW.updated_at ELSE null END,
    NEW.provider_message_id,
    NEW.error_message,
    NEW.created_at,
    NEW.updated_at
  )
  ON CONFLICT (id) DO UPDATE SET
    status = EXCLUDED.status,
    attempts = EXCLUDED.attempts,
    "sentAt" = EXCLUDED."sentAt",
    "providerId" = EXCLUDED."providerId",
    error = EXCLUDED.error,
    "updatedAt" = EXCLUDED."updatedAt";

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_email_jobs_to_old ON email_jobs;
CREATE TRIGGER trigger_sync_email_jobs_to_old
AFTER INSERT OR UPDATE ON email_jobs
FOR EACH ROW
EXECUTE FUNCTION sync_email_jobs_to_old();

-- Sync email_jobs delete
CREATE OR REPLACE FUNCTION sync_email_jobs_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM "EmailJob" WHERE id = OLD.id::text;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_email_jobs_delete ON email_jobs;
CREATE TRIGGER trigger_sync_email_jobs_delete
AFTER DELETE ON email_jobs
FOR EACH ROW
EXECUTE FUNCTION sync_email_jobs_delete();


-- Sync email_events (new) -> EmailLog (old)
CREATE OR REPLACE FUNCTION sync_email_events_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_user_id text;
  v_to_email text;
  v_step_number int;
  v_subject text;
  v_status text;
  v_error text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.event_type NOT IN ('sent', 'failed', 'bounced') THEN
    RETURN NEW;
  END IF;

  SELECT email INTO v_to_email FROM contacts WHERE id = NEW.contact_id;
  
  SELECT user_id::text, campaign_step_id INTO v_user_id, v_step_number
  FROM email_jobs WHERE id = NEW.job_id;

  SELECT step_number, subject INTO v_step_number, v_subject
  FROM campaign_steps WHERE id = (SELECT campaign_step_id FROM email_jobs WHERE id = NEW.job_id);

  v_status := CASE NEW.event_type
    WHEN 'sent' THEN 'SENT'
    ELSE 'FAILED'
  END;

  v_error := NEW.metadata->>'error';

  INSERT INTO "EmailLog" (
    id, "userId", "campaignId", "recipientId", step, "toEmail", subject, status, "providerId", error, "createdAt", "updatedAt"
  ) VALUES (
    NEW.id::text,
    v_user_id,
    NEW.campaign_id::text,
    NEW.contact_id::text,
    COALESCE(v_step_number, 1),
    COALESCE(v_to_email, ''),
    COALESCE(v_subject, ''),
    v_status,
    NEW.provider_message_id,
    v_error,
    NEW.created_at,
    NEW.created_at
  )
  ON CONFLICT (id) DO NOTHING;

  UPDATE "Recipient"
  SET status = v_status
  WHERE id = NEW.contact_id::text;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_email_events_to_old ON email_events;
CREATE TRIGGER trigger_sync_email_events_to_old
AFTER INSERT ON email_events
FOR EACH ROW
EXECUTE FUNCTION sync_email_events_to_old();


-- Sync contacts (new updates) -> Recipient (old updates)
CREATE OR REPLACE FUNCTION sync_contacts_to_old()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  UPDATE "Recipient"
  SET status = UPPER(NEW.status)
  WHERE id = NEW.id::text;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sync_contacts_to_old ON contacts;
CREATE TRIGGER trigger_sync_contacts_to_old
AFTER UPDATE ON contacts
FOR EACH ROW
EXECUTE FUNCTION sync_contacts_to_old();


-- 8. Create transactional database RPC functions

-- request_beta_access RPC
CREATE OR REPLACE FUNCTION request_beta_access(
  p_user_id uuid,
  p_workspace_id uuid,
  p_requested_plan text
)
RETURNS json AS $$
DECLARE
  v_lite_count int;
  v_starter_count int;
  v_total_count int;
  v_status text;
  v_plan text;
BEGIN
  -- Normalize plan
  v_plan := LOWER(TRIM(p_requested_plan));
  IF v_plan = 'starter' THEN
    v_plan := 'starter';
  END IF;

  IF v_plan NOT IN ('lite', 'starter') THEN
    RAISE EXCEPTION 'Invalid requested plan: %', p_requested_plan;
  END IF;

  LOCK TABLE beta_access IN EXCLUSIVE MODE;

  SELECT status INTO v_status
  FROM beta_access
  WHERE user_id = p_user_id AND workspace_id = p_workspace_id;

  IF FOUND THEN
    SELECT COUNT(*)::int INTO v_lite_count FROM beta_access WHERE plan_type = 'lite' AND status = 'accepted';
    SELECT COUNT(*)::int INTO v_starter_count FROM beta_access WHERE plan_type = 'starter' AND status = 'accepted';
    SELECT COUNT(*)::int INTO v_total_count FROM beta_access WHERE status = 'accepted';

    RETURN json_build_object(
      'status', v_status,
      'plan_type', v_plan,
      'lite_count', v_lite_count,
      'starter_count', v_starter_count,
      'total_count', v_total_count
    );
  END IF;

  SELECT COUNT(*)::int INTO v_lite_count FROM beta_access WHERE plan_type = 'lite' AND status = 'accepted';
  SELECT COUNT(*)::int INTO v_starter_count FROM beta_access WHERE plan_type = 'starter' AND status = 'accepted';
  SELECT COUNT(*)::int INTO v_total_count FROM beta_access WHERE status = 'accepted';

  IF v_plan = 'lite' THEN
    IF v_lite_count < 30 AND v_total_count < 50 THEN
      v_status := 'accepted';
      v_lite_count := v_lite_count + 1;
      v_total_count := v_total_count + 1;
    ELSE
      v_status := 'waitlisted';
    END IF;
  ELSIF v_plan = 'starter' THEN
    IF v_starter_count < 20 AND v_total_count < 50 THEN
      v_status := 'accepted';
      v_starter_count := v_starter_count + 1;
      v_total_count := v_total_count + 1;
    ELSE
      v_status := 'waitlisted';
    END IF;
  END IF;

  INSERT INTO beta_access (
    id, user_id, workspace_id, plan_type, status,
    accepted_at, waitlisted_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(), p_user_id, p_workspace_id, v_plan, v_status,
    CASE WHEN v_status = 'accepted' THEN now() ELSE null END,
    CASE WHEN v_status = 'waitlisted' THEN now() ELSE null END,
    now(), now()
  );

  RETURN json_build_object(
    'status', v_status,
    'plan_type', v_plan,
    'lite_count', v_lite_count,
    'starter_count', v_starter_count,
    'total_count', v_total_count
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- claim_due_email_jobs RPC
CREATE OR REPLACE FUNCTION claim_due_email_jobs(batch_size int, worker_id text)
RETURNS SETOF email_jobs AS $$
BEGIN
  RETURN QUERY
  WITH target_jobs AS (
    SELECT j.id
    FROM email_jobs j
    JOIN campaigns c ON j.campaign_id = c.id
    JOIN contacts co ON j.contact_id = co.id
    JOIN beta_access ba ON j.workspace_id = ba.workspace_id
    WHERE j.status IN ('pending', 'scheduled')
      AND j.send_at <= now()
      AND (j.locked_at IS NULL OR j.locked_at <= now() - INTERVAL '15 minutes')
      AND c.status = 'sending'
      AND co.status = 'active'
      AND ba.status = 'accepted'
      AND NOT EXISTS (
        SELECT 1 FROM suppression_list s
        WHERE s.workspace_id = j.workspace_id AND s.email = co.email
      )
      AND NOT EXISTS (
        SELECT 1 FROM unsubscribes u
        WHERE u.workspace_id = j.workspace_id AND u.email = co.email
      )
      AND NOT EXISTS (
        SELECT 1 FROM workspace_usage_daily wud
        WHERE wud.workspace_id = j.workspace_id
          AND wud.date = CURRENT_DATE
          AND wud.sent_count >= (
            CASE
              WHEN ba.plan_type = 'lite' THEN 50
              WHEN ba.plan_type = 'starter' AND ba.manual_250_daily_limit_approved = true THEN 250
              WHEN ba.plan_type = 'starter' THEN 100
              ELSE 0
            END
          )
      )
    ORDER BY j.send_at ASC
    LIMIT batch_size
    FOR UPDATE SKIP LOCKED
  )
  UPDATE email_jobs ej
  SET status = 'sending',
      locked_at = now(),
      lock_token = worker_id,
      attempt_count = attempt_count + 1,
      updated_at = now()
  FROM target_jobs
  WHERE ej.id = target_jobs.id
  RETURNING ej.*;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- increment_workspace_usage RPC
CREATE OR REPLACE FUNCTION increment_workspace_usage(
  p_workspace_id uuid,
  p_plan_type text,
  p_sent_count int,
  p_failed_count int,
  p_skipped_count int
)
RETURNS void AS $$
BEGIN
  INSERT INTO workspace_usage_daily (
    workspace_id, date, sent_count, failed_count, skipped_count, plan_type, created_at, updated_at
  ) VALUES (
    p_workspace_id, CURRENT_DATE, p_sent_count, p_failed_count, p_skipped_count, p_plan_type, now(), now()
  )
  ON CONFLICT (workspace_id, date) DO UPDATE SET
    sent_count = workspace_usage_daily.sent_count + p_sent_count,
    failed_count = workspace_usage_daily.failed_count + p_failed_count,
    skipped_count = workspace_usage_daily.skipped_count + p_skipped_count,
    updated_at = now();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
