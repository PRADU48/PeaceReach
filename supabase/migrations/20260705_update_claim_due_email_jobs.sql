-- 20260705_update_claim_due_email_jobs.sql
-- Update claim_due_email_jobs RPC to enforce free beta expires_at checks and daily limits (25 emails/day cap)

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
      AND co.status IN ('active', 'sent', 'pending')
      AND ba.status = 'accepted'
      AND (ba.expires_at IS NULL OR ba.expires_at > now())
      AND ba.revoked_at IS NULL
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
              WHEN ba.source = 'free_beta_6_months' THEN 25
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

-- Insert migration version entry
INSERT INTO supabase_migrations.schema_migrations (version)
VALUES ('20260705_update_claim_due_email_jobs.sql')
ON CONFLICT (version) DO NOTHING;
