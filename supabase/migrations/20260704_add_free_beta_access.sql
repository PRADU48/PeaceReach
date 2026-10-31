-- 20260704_add_free_beta_access.sql
-- Migration to support 6-month free beta access mode without interfering with paid beta seats

-- 1. Add free beta columns to existing beta_access table
ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS seat_type text DEFAULT 'public'
  CHECK (seat_type IN ('public', 'founder'));

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS granted_plan text DEFAULT 'lite'
  CHECK (granted_plan IN ('lite', 'starter'));

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS granted_by uuid REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS source text DEFAULT 'paid_beta'
  CHECK (source IN ('paid_beta', 'free_beta_6_months'));

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

ALTER TABLE beta_access ADD COLUMN IF NOT EXISTS revoke_reason text;

-- 2. Create performance indexes
CREATE INDEX IF NOT EXISTS beta_access_free_beta_source_status_idx
  ON beta_access (source, status) WHERE source = 'free_beta_6_months';

CREATE INDEX IF NOT EXISTS beta_access_free_beta_expires_at_idx
  ON beta_access (expires_at) WHERE source = 'free_beta_6_months';

-- 3. Create request_free_beta_access RPC
CREATE OR REPLACE FUNCTION request_free_beta_access(
  p_user_id uuid,
  p_workspace_id uuid,
  p_seat_type text,       -- 'public' | 'founder'
  p_granted_plan text,     -- 'lite' | 'starter'
  p_expires_at timestamptz,
  p_max_public int DEFAULT 25,
  p_max_founder int DEFAULT 1,
  p_max_total int DEFAULT 26
) RETURNS json AS $$
DECLARE
  v_public_count int;
  v_founder_count int;
  v_total_count int;
  v_status text;
  v_existing_status text;
  v_existing_plan text;
  v_existing_seat_type text;
  v_existing_source text;
BEGIN
  -- Normalize parameters
  IF p_seat_type NOT IN ('public', 'founder') THEN
    RAISE EXCEPTION 'Invalid seat type: %', p_seat_type;
  END IF;

  IF p_granted_plan NOT IN ('lite', 'starter') THEN
    RAISE EXCEPTION 'Invalid granted plan: %', p_granted_plan;
  END IF;

  -- Lock the table to prevent race conditions in seat counts
  LOCK TABLE beta_access IN EXCLUSIVE MODE;

  -- Check if user already has any beta_access record
  SELECT status, plan_type, seat_type, source INTO v_existing_status, v_existing_plan, v_existing_seat_type, v_existing_source
  FROM beta_access
  WHERE user_id = p_user_id AND workspace_id = p_workspace_id;

  IF FOUND THEN
    -- Count current accepted seats for free beta
    SELECT COUNT(*)::int INTO v_public_count FROM beta_access
    WHERE source = 'free_beta_6_months' AND status = 'accepted' AND seat_type = 'public'
      AND (expires_at IS NULL OR expires_at > now()) AND revoked_at IS NULL;

    SELECT COUNT(*)::int INTO v_founder_count FROM beta_access
    WHERE source = 'free_beta_6_months' AND status = 'accepted' AND seat_type = 'founder'
      AND (expires_at IS NULL OR expires_at > now()) AND revoked_at IS NULL;

    RETURN json_build_object(
      'status', v_existing_status,
      'plan_type', v_existing_plan,
      'seat_type', COALESCE(v_existing_seat_type, 'public'),
      'public_count', v_public_count,
      'founder_count', v_founder_count,
      'total_count', v_public_count + v_founder_count,
      'already_exists', true
    );
  END IF;

  -- Count active public vs founder seats (non-expired, non-revoked free beta)
  SELECT COUNT(*)::int INTO v_public_count FROM beta_access
  WHERE source = 'free_beta_6_months' AND status = 'accepted' AND seat_type = 'public'
    AND (expires_at IS NULL OR expires_at > now()) AND revoked_at IS NULL;

  SELECT COUNT(*)::int INTO v_founder_count FROM beta_access
  WHERE source = 'free_beta_6_months' AND status = 'accepted' AND seat_type = 'founder'
    AND (expires_at IS NULL OR expires_at > now()) AND revoked_at IS NULL;

  v_total_count := v_public_count + v_founder_count;

  -- Allocate based on seat type and limits
  IF p_seat_type = 'founder' THEN
    IF v_founder_count < p_max_founder AND v_total_count < p_max_total THEN
      v_status := 'accepted';
      v_founder_count := v_founder_count + 1;
    ELSE
      v_status := 'waitlisted';
    END IF;
  ELSE
    IF v_public_count < p_max_public AND v_total_count < p_max_total THEN
      v_status := 'accepted';
      v_public_count := v_public_count + 1;
    ELSE
      v_status := 'waitlisted';
    END IF;
  END IF;

  INSERT INTO beta_access (
    id, user_id, workspace_id, plan_type, status,
    accepted_at, waitlisted_at, created_at, updated_at,
    seat_type, granted_plan, expires_at, source
  ) VALUES (
    gen_random_uuid(), p_user_id, p_workspace_id, p_granted_plan, v_status,
    CASE WHEN v_status = 'accepted' THEN now() ELSE null END,
    CASE WHEN v_status = 'waitlisted' THEN now() ELSE null END,
    now(), now(),
    p_seat_type, p_granted_plan, p_expires_at, 'free_beta_6_months'
  );

  RETURN json_build_object(
    'status', v_status,
    'plan_type', p_granted_plan,
    'seat_type', p_seat_type,
    'public_count', v_public_count,
    'founder_count', v_founder_count,
    'total_count', v_public_count + v_founder_count,
    'already_exists', false
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4. Update the sync_user_billing_to_beta_access trigger function to set source='paid_beta' on paid subscription activations
CREATE OR REPLACE FUNCTION sync_user_billing_to_beta_access()
RETURNS TRIGGER AS $$
DECLARE
  v_user_uuid      uuid;
  v_workspace_uuid uuid;
  v_beta_plan_type text;
  v_beta_status    text;
BEGIN
  -- Status guard: skip if nothing billing-relevant changed
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."currentPlanId" IS NOT DISTINCT FROM OLD."currentPlanId")
       AND (NEW."subscriptionStatus" IS NOT DISTINCT FROM OLD."subscriptionStatus") THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Guard: skip if no plan set yet (free/unsubscribed users)
  IF NEW."currentPlanId" IS NULL THEN
    RETURN NEW;
  END IF;

  -- Map values
  v_beta_plan_type := map_plan_id_to_beta_plan_type(NEW."currentPlanId");
  IF v_beta_plan_type IS NULL THEN
    -- Unknown plan ID — fail closed: do not grant access
    RETURN NEW;
  END IF;

  v_beta_status := map_subscription_status_to_beta_status(
    COALESCE(NEW."subscriptionStatus", '')
  );

  -- Resolve user UUID
  v_user_uuid := text_to_uuid(NEW.id);
  v_workspace_uuid := v_user_uuid;

  -- Upsert beta_access row: update source to 'paid_beta' to release any free beta seat
  UPDATE beta_access
  SET
    plan_type  = v_beta_plan_type,
    status     = v_beta_status,
    source     = 'paid_beta',
    accepted_at = CASE
                    WHEN v_beta_status = 'accepted'
                         AND (plan_type IS DISTINCT FROM v_beta_plan_type
                              OR status IS DISTINCT FROM 'accepted'
                              OR source IS DISTINCT FROM 'paid_beta')
                    THEN now()
                    ELSE accepted_at
                  END,
    updated_at = now()
  WHERE user_id = v_user_uuid
    AND workspace_id = v_workspace_uuid;

  -- If no row exists yet, insert one
  IF NOT FOUND AND v_beta_status = 'accepted' THEN
    INSERT INTO beta_access (
      id, user_id, workspace_id, plan_type, status,
      accepted_at, created_at, updated_at, source
    ) VALUES (
      gen_random_uuid(),
      v_user_uuid,
      v_workspace_uuid,
      v_beta_plan_type,
      v_beta_status,
      now(),
      now(),
      now(),
      'paid_beta'
    )
    ON CONFLICT (user_id, workspace_id) DO UPDATE
      SET plan_type  = EXCLUDED.plan_type,
          status     = EXCLUDED.status,
          accepted_at = EXCLUDED.accepted_at,
          source      = EXCLUDED.source,
          updated_at  = EXCLUDED.updated_at;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. Register migration version
INSERT INTO supabase_migrations.schema_migrations (version)
VALUES ('20260704_add_free_beta_access.sql')
ON CONFLICT (version) DO NOTHING;
