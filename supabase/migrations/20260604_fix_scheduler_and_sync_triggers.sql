-- 20260604_fix_scheduler_and_sync_triggers.sql
-- Fix campaign scheduler delay steps, recipient status updates, and EmailJob bidirectional sync triggers

-- 1. Update claim_due_email_jobs RPC to allow contacts with 'sent' status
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
      AND co.status IN ('active', 'sent')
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


-- 2. Update sync_email_events_to_old() to safely sync Recipient status
CREATE OR REPLACE FUNCTION sync_email_events_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_old_status text;
BEGIN
  -- Prevent infinite recursion
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  v_old_status := CASE NEW.event_type
    WHEN 'sent' THEN 'SENT'
    WHEN 'opened' THEN 'OPENED'
    WHEN 'clicked' THEN 'CLICKED'
    WHEN 'replied' THEN 'REPLIED'
    WHEN 'bounced' THEN 'FAILED'
    WHEN 'failed' THEN 'FAILED'
    WHEN 'unsubscribed' THEN 'UNSUBSCRIBED'
    ELSE 'SENT'
  END;

  -- 1. Sync event to old EmailLog
  BEGIN
    INSERT INTO "EmailLog" (
      id, "emailJobId", "recipientId", "campaignId", status, "sentAt", "openedAt", "clickedAt", "repliedAt", "bouncedAt", "createdAt"
    ) VALUES (
      NEW.id::text,
      COALESCE(NEW.job_id::text, ''),
      NEW.contact_id::text,
      NEW.campaign_id::text,
      v_old_status::"EmailLogStatus",
      CASE WHEN NEW.event_type = 'sent' THEN NEW.created_at ELSE null END,
      CASE WHEN NEW.event_type = 'opened' THEN NEW.created_at ELSE null END,
      CASE WHEN NEW.event_type = 'clicked' THEN NEW.created_at ELSE null END,
      CASE WHEN NEW.event_type = 'replied' THEN NEW.created_at ELSE null END,
      CASE WHEN NEW.event_type = 'bounced' THEN NEW.created_at ELSE null END,
      NEW.created_at
    )
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status,
      "openedAt" = COALESCE(EXCLUDED."openedAt", "EmailLog"."openedAt"),
      "clickedAt" = COALESCE(EXCLUDED."clickedAt", "EmailLog"."clickedAt"),
      "repliedAt" = COALESCE(EXCLUDED."repliedAt", "EmailLog"."repliedAt"),
      "bouncedAt" = COALESCE(EXCLUDED."bouncedAt", "EmailLog"."bouncedAt");
  EXCEPTION WHEN foreign_key_violation OR unique_violation THEN
    NULL;
  END;

  -- 2. Safely sync status to old Recipient table
  BEGIN
    UPDATE "Recipient"
    SET status = v_old_status::"RecipientStatus"
    WHERE id = NEW.contact_id::text;
  EXCEPTION WHEN foreign_key_violation OR unique_violation THEN
    NULL;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- 3. Create triggers to sync "EmailJob" (old camelCase table) -> email_jobs (new snake_case table)

CREATE OR REPLACE FUNCTION sync_email_jobs_from_old()
RETURNS TRIGGER AS $$
DECLARE
  v_workspace_id uuid;
  v_email_account_id uuid;
  v_campaign_step_id uuid;
  v_status text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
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

CREATE OR REPLACE FUNCTION sync_email_jobs_from_old_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;

  DELETE FROM email_jobs WHERE id = text_to_uuid(OLD.id);
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- Register triggers on "EmailJob"
DROP TRIGGER IF EXISTS trigger_sync_email_jobs_from_old ON "EmailJob";
CREATE TRIGGER trigger_sync_email_jobs_from_old
AFTER INSERT OR UPDATE ON "EmailJob"
FOR EACH ROW
EXECUTE FUNCTION sync_email_jobs_from_old();

DROP TRIGGER IF EXISTS trigger_sync_email_jobs_from_old_delete ON "EmailJob";
CREATE TRIGGER trigger_sync_email_jobs_from_old_delete
AFTER DELETE ON "EmailJob"
FOR EACH ROW
EXECUTE FUNCTION sync_email_jobs_from_old_delete();
