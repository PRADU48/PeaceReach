-- Fix: Make sync_email_jobs_to_old() fault-tolerant.
-- When the old EmailJob table has FK constraints to old User/Campaign/Recipient tables,
-- records created only in the new schema will fail to sync. The sync trigger should
-- NOT block operations on the new schema — it's best-effort reverse sync.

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

-- Also make sync_email_events_to_old fault-tolerant
CREATE OR REPLACE FUNCTION sync_email_events_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_old_status text;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  v_old_status := CASE NEW.event_type
    WHEN 'sent' THEN 'SENT'
    WHEN 'opened' THEN 'OPENED'
    WHEN 'clicked' THEN 'CLICKED'
    WHEN 'replied' THEN 'REPLIED'
    WHEN 'bounced' THEN 'BOUNCED'
    WHEN 'failed' THEN 'FAILED'
    WHEN 'unsubscribed' THEN 'UNSUBSCRIBED'
    ELSE 'SENT'
  END;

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

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
