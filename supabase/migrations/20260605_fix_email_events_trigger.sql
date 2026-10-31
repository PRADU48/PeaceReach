-- 20260605_fix_email_events_trigger.sql
-- Fix sync_email_events_to_old() to use correct EmailLog columns and catch all exceptions to prevent blocker failures

CREATE OR REPLACE FUNCTION sync_email_events_to_old()
RETURNS TRIGGER AS $$
DECLARE
  v_user_id text;
  v_to_email text;
  v_step_number int;
  v_subject text;
  v_old_status text;
  v_error text;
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
    -- Resolve required fields
    SELECT email INTO v_to_email FROM contacts WHERE id = NEW.contact_id;
    
    SELECT user_id::text INTO v_user_id FROM email_jobs WHERE id = NEW.job_id;
    IF v_user_id IS NULL THEN
      SELECT user_id::text INTO v_user_id FROM campaigns WHERE id = NEW.campaign_id;
    END IF;

    SELECT step_number, subject INTO v_step_number, v_subject
    FROM campaign_steps 
    WHERE id = (SELECT campaign_step_id FROM email_jobs WHERE id = NEW.job_id);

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
      v_old_status,
      NEW.provider_message_id,
      v_error,
      NEW.created_at,
      NEW.created_at
    )
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status,
      error = EXCLUDED.error,
      "updatedAt" = EXCLUDED."updatedAt";
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 2. Safely sync status to old Recipient table
  BEGIN
    UPDATE "Recipient"
    SET status = v_old_status::"RecipientStatus"
    WHERE id = NEW.contact_id::text;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
