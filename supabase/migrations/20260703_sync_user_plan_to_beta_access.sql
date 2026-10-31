-- 20260703_sync_user_plan_to_beta_access.sql
-- Ensure User.currentPlanId and User.subscriptionStatus cannot drift from
-- beta_access.plan_type and beta_access.status used by claim_due_email_jobs RPC.
--
-- Constraints:
--   beta_access.plan_type CHECK (plan_type IN ('lite', 'starter'))
--     → PaceReach 'lite' → 'lite'
--     → PaceReach 'starter' → 'starter'
--   beta_access.status CHECK (status IN ('accepted', 'waitlisted', 'rejected', 'cancelled'))
--     → User.subscriptionStatus = 'ACTIVE' → 'accepted'
--     → anything else                      → 'cancelled'
--
-- Safety:
--   • Only runs when currentPlanId or subscriptionStatus actually changes (status guard).
--   • Uses ON CONFLICT DO UPDATE so it is safe for both existing and new rows.
--   • The beta_access row must already exist and have status='accepted' for the RPC to allow mail.
--   • Trigger only fires on INSERT OR UPDATE to "User"; DELETE is handled by FK cascade.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Helper: map PaceReach plan ID to beta_access plan_type
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION map_plan_id_to_beta_plan_type(plan_id text)
RETURNS text AS $$
BEGIN
  RETURN CASE LOWER(TRIM(plan_id))
    WHEN 'lite'    THEN 'lite'
    WHEN 'starter' THEN 'starter'
    ELSE NULL
  END;
END;
$$ LANGUAGE plpgsql IMMUTABLE;



-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Helper: map User.subscriptionStatus to beta_access.status
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION map_subscription_status_to_beta_status(sub_status text)
RETURNS text AS $$
BEGIN
  RETURN CASE UPPER(TRIM(sub_status))
    WHEN 'ACTIVE' THEN 'accepted'
    ELSE 'cancelled'           -- PAST_DUE / CANCELLED / EXPIRED / NULL → revoke
  END;
END;
$$ LANGUAGE plpgsql IMMUTABLE;


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Trigger function: sync "User" → beta_access
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sync_user_billing_to_beta_access()
RETURNS TRIGGER AS $$
DECLARE
  v_user_uuid      uuid;
  v_workspace_uuid uuid;
  v_beta_plan_type text;
  v_beta_status    text;
BEGIN
  -- ── Status guard: skip if nothing billing-relevant changed ──────────────
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."currentPlanId" IS NOT DISTINCT FROM OLD."currentPlanId")
       AND (NEW."subscriptionStatus" IS NOT DISTINCT FROM OLD."subscriptionStatus") THEN
      RETURN NEW;
    END IF;
  END IF;

  -- ── Guard: skip if no plan set yet (free/unsubscribed users) ────────────
  IF NEW."currentPlanId" IS NULL THEN
    RETURN NEW;
  END IF;

  -- ── Map values ───────────────────────────────────────────────────────────
  v_beta_plan_type := map_plan_id_to_beta_plan_type(NEW."currentPlanId");
  IF v_beta_plan_type IS NULL THEN
    -- Unknown plan ID — fail closed: do not grant access
    RETURN NEW;
  END IF;

  v_beta_status := map_subscription_status_to_beta_status(
    COALESCE(NEW."subscriptionStatus", '')
  );

  -- ── Resolve user UUID via text_to_uuid (same utility used elsewhere) ────
  v_user_uuid := text_to_uuid(NEW.id);

  -- ── Resolve workspace: use the canonical workspace that shares the user ID
  --    (matches the pattern in sync_user_to_users where workspace id = user id)
  v_workspace_uuid := v_user_uuid;

  -- ── Upsert beta_access row ───────────────────────────────────────────────
  --    ON CONFLICT preserves accepted_at / waitlisted_at when already set.
  --    We do NOT update manual_250_daily_limit_approved — that is an admin field.
  UPDATE beta_access
  SET
    plan_type  = v_beta_plan_type,
    status     = v_beta_status,
    accepted_at = CASE
                    WHEN v_beta_status = 'accepted'
                         AND (plan_type IS DISTINCT FROM v_beta_plan_type
                              OR status IS DISTINCT FROM 'accepted')
                    THEN now()
                    ELSE accepted_at
                  END,
    updated_at = now()
  WHERE user_id = v_user_uuid
    AND workspace_id = v_workspace_uuid;

  -- If no row exists yet (user was created before beta_access provisioning),
  -- insert one.  Only insert when the new status is 'accepted' to avoid
  -- creating stale 'cancelled' rows for users who never subscribed.
  IF NOT FOUND AND v_beta_status = 'accepted' THEN
    INSERT INTO beta_access (
      id, user_id, workspace_id, plan_type, status,
      accepted_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(),
      v_user_uuid,
      v_workspace_uuid,
      v_beta_plan_type,
      v_beta_status,
      now(),
      now(),
      now()
    )
    ON CONFLICT (user_id, workspace_id) DO UPDATE
      SET plan_type  = EXCLUDED.plan_type,
          status     = EXCLUDED.status,
          accepted_at = EXCLUDED.accepted_at,
          updated_at  = EXCLUDED.updated_at;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Attach trigger to "User" table
-- ─────────────────────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trigger_sync_user_billing_to_beta_access ON "User";
CREATE TRIGGER trigger_sync_user_billing_to_beta_access
AFTER INSERT OR UPDATE OF "currentPlanId", "subscriptionStatus"
ON "User"
FOR EACH ROW
EXECUTE FUNCTION sync_user_billing_to_beta_access();


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. One-time back-fill: sync all existing users who already have an active plan
--    This fixes any existing drift without touching future rows.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  r RECORD;
  v_beta_plan_type text;
  v_beta_status    text;
  v_user_uuid      uuid;
BEGIN
  FOR r IN
    SELECT id, "currentPlanId", "subscriptionStatus"
    FROM "User"
    WHERE "currentPlanId" IS NOT NULL
  LOOP
    v_beta_plan_type := map_plan_id_to_beta_plan_type(r."currentPlanId");
    IF v_beta_plan_type IS NULL THEN
      CONTINUE;
    END IF;

    v_beta_status := map_subscription_status_to_beta_status(
      COALESCE(r."subscriptionStatus", '')
    );
    v_user_uuid := text_to_uuid(r.id);

    UPDATE beta_access
    SET
      plan_type  = v_beta_plan_type,
      status     = v_beta_status,
      accepted_at = CASE
                      WHEN v_beta_status = 'accepted' AND status IS DISTINCT FROM 'accepted'
                      THEN now()
                      ELSE accepted_at
                    END,
      updated_at = now()
    WHERE user_id = v_user_uuid
      AND workspace_id = v_user_uuid;

    -- Insert only if missing and subscription is active
    IF NOT FOUND AND v_beta_status = 'accepted' THEN
      INSERT INTO beta_access (
        id, user_id, workspace_id, plan_type, status,
        accepted_at, created_at, updated_at
      ) VALUES (
        gen_random_uuid(),
        v_user_uuid,
        v_user_uuid,
        v_beta_plan_type,
        v_beta_status,
        now(),
        now(),
        now()
      )
      ON CONFLICT (user_id, workspace_id) DO UPDATE
        SET plan_type  = EXCLUDED.plan_type,
            status     = EXCLUDED.status,
            accepted_at = EXCLUDED.accepted_at,
            updated_at  = EXCLUDED.updated_at;
    END IF;
  END LOOP;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Register migration version
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO supabase_migrations.schema_migrations (version)
VALUES ('20260703_sync_user_plan_to_beta_access.sql')
ON CONFLICT (version) DO NOTHING;
