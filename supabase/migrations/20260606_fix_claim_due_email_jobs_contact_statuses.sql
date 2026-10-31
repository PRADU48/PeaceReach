-- 20260606_fix_claim_due_email_jobs_contact_statuses.sql
-- Durable fixes for scheduler contact status claiming and trigger recursion check replacements

-- 1. Update claim_due_email_jobs RPC to allow pending, active, and sent contacts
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
      AND co.status IN ('active', 'sent', 'pending') -- Added pending status to allow newly imported/launched contacts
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


-- 2. Update sync_recipient_to_contacts trigger function to use status guard
CREATE OR REPLACE FUNCTION sync_recipient_to_contacts()
RETURNS TRIGGER AS $$
DECLARE
  v_workspace_id uuid;
  v_first_name text;
  v_last_name text;
BEGIN
  -- Safe status guard to prevent infinite recursion loop
  IF TG_OP = 'UPDATE' AND NEW.status::text = OLD.status::text AND NEW.email = OLD.email AND NEW.name IS NOT DISTINCT FROM OLD.name AND NEW.company IS NOT DISTINCT FROM OLD.company THEN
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


-- 3. Update sync_contacts_to_old trigger function to use status guard
CREATE OR REPLACE FUNCTION sync_contacts_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_old_status "RecipientStatus";
BEGIN
  -- Safe status guard to prevent infinite recursion loop
  IF TG_OP = 'UPDATE' AND NEW.status::text = OLD.status::text AND NEW.email = OLD.email AND NEW.first_name IS NOT DISTINCT FROM OLD.first_name AND NEW.last_name IS NOT DISTINCT FROM OLD.last_name AND NEW.company IS NOT DISTINCT FROM OLD.company THEN
    RETURN NEW;
  END IF;

  v_old_status := CASE NEW.status
    WHEN 'pending' THEN 'PENDING'::"RecipientStatus"
    WHEN 'active' THEN 'PENDING'::"RecipientStatus"
    WHEN 'sent' THEN 'SENT'::"RecipientStatus"
    ELSE 'FAILED'::"RecipientStatus"
  END;

  UPDATE "Recipient"
  SET status = v_old_status
  WHERE id = NEW.id::text;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 4. Update sync_email_jobs_from_old trigger function to use status guard
CREATE OR REPLACE FUNCTION sync_email_jobs_from_old()
RETURNS TRIGGER AS $$
DECLARE
  v_workspace_id uuid;
  v_email_account_id uuid;
  v_campaign_step_id uuid;
  v_status text;
BEGIN
  -- Safe status guard to prevent infinite recursion loop
  IF TG_OP = 'UPDATE' AND NEW.status::text = OLD.status::text AND NEW.attempts = OLD.attempts AND NEW.error IS NOT DISTINCT FROM OLD.error THEN
    RETURN NEW;
  END IF;

  -- Resolve workspace_id from campaign
  SELECT workspace_id INTO v_workspace_id 
  FROM campaigns 
  WHERE id = text_to_uuid(NEW."campaignId");

  IF v_workspace_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Resolve email_account_id (pick the first available for this workspace, fallback to any)
  SELECT id INTO v_email_account_id 
  FROM email_accounts 
  WHERE workspace_id = v_workspace_id 
  LIMIT 1;

  IF v_email_account_id IS NULL THEN
    SELECT id INTO v_email_account_id FROM email_accounts LIMIT 1;
  END IF;

  -- Resolve campaign_step_id matching campaign and step_number
  SELECT id INTO v_campaign_step_id 
  FROM campaign_steps 
  WHERE campaign_id = text_to_uuid(NEW."campaignId") 
    AND step_number = NEW.step;

  -- Map old Uppercase status to new lowercase status
  v_status := CASE NEW.status::text
    WHEN 'PENDING' THEN 'pending'
    WHEN 'PROCESSING' THEN 'sending'
    WHEN 'SENT' THEN 'sent'
    WHEN 'FAILED' THEN 'failed'
    WHEN 'CANCELED' THEN 'cancelled'
    ELSE 'pending'
  END;

  INSERT INTO email_jobs (
    id, user_id, workspace_id, campaign_id, contact_id, email_account_id, campaign_step_id, status, send_at, attempt_count, provider_message_id, error_message, created_at, updated_at
  ) VALUES (
    text_to_uuid(NEW.id),
    text_to_uuid(NEW."userId"),
    v_workspace_id,
    text_to_uuid(NEW."campaignId"),
    text_to_uuid(NEW."recipientId"),
    v_email_account_id,
    v_campaign_step_id,
    v_status,
    NEW."sendAt",
    NEW.attempts,
    NEW."providerId",
    NEW.error,
    NEW."createdAt",
    NEW."updatedAt"
  )
  ON CONFLICT (id) DO UPDATE SET
    status = EXCLUDED.status,
    attempt_count = EXCLUDED.attempt_count,
    provider_message_id = EXCLUDED.provider_message_id,
    error_message = EXCLUDED.error_message,
    updated_at = EXCLUDED.updated_at;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 5. Update sync_email_jobs_to_old trigger function to use status guard
CREATE OR REPLACE FUNCTION sync_email_jobs_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_step_number int;
  v_subject text;
  v_body text;
  v_old_status text;
BEGIN
  -- Safe status guard to prevent infinite recursion loop
  IF TG_OP = 'UPDATE' AND NEW.status::text = OLD.status::text AND NEW.attempt_count = OLD.attempt_count AND NEW.error_message IS NOT DISTINCT FROM OLD.error_message THEN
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

  BEGIN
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
      v_old_status::"EmailJobStatus",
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
  EXCEPTION WHEN foreign_key_violation OR unique_violation THEN
    -- Best-effort sync to old table; skip if FK constraints prevent it
    NULL;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 6. Insert migration version entry
INSERT INTO supabase_migrations.schema_migrations (version)
VALUES ('20260606_fix_claim_due_email_jobs_contact_statuses.sql')
ON CONFLICT (version) DO NOTHING;
