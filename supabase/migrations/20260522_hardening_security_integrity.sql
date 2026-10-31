-- =============================================================================
-- HARDENING MIGRATION: Security, Integrity, Immutability
-- Parts 1, 4, 5, 8, 9
-- =============================================================================

-- -------------------------------------------------------------------------
-- PART 1: AdminActionLog table for admin action audit trail
-- -------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "AdminActionLog" (
  id text PRIMARY KEY,
  "actorId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  action text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  "ipAddress" text,
  "requestId" text,
  result text, -- 'success' | 'error'
  error text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "AdminActionLog_actorId_createdAt_idx"
  ON "AdminActionLog" ("actorId", "createdAt");

CREATE INDEX IF NOT EXISTS "AdminActionLog_action_idx"
  ON "AdminActionLog" (action, "createdAt");

-- -------------------------------------------------------------------------
-- PART 4: SubscriptionTransitionRules — DB-level state machine enforcement
-- -------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "SubscriptionTransitionRules" (
  from_status text NOT NULL,
  to_status text NOT NULL,
  PRIMARY KEY (from_status, to_status)
);

-- Populate allowed transitions (idempotent)
INSERT INTO "SubscriptionTransitionRules" (from_status, to_status) VALUES
  ('PENDING', 'ACTIVE'),
  ('PENDING', 'FAILED'),
  ('PENDING', 'CANCELLED'),
  ('ACTIVE', 'PAST_DUE'),
  ('ACTIVE', 'CANCELLED'),
  ('PAST_DUE', 'ACTIVE'),
  ('PAST_DUE', 'EXPIRED'),
  ('PAST_DUE', 'CANCELLED')
ON CONFLICT (from_status, to_status) DO NOTHING;

-- Replace the existing trigger with one that enforces transition rules from the DB table
CREATE OR REPLACE FUNCTION enforce_subscription_transition()
RETURNS trigger AS $$
BEGIN
  -- Skip if status hasn't changed
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  -- Check transition is allowed
  IF NOT EXISTS (
    SELECT 1 FROM "SubscriptionTransitionRules"
    WHERE from_status = OLD.status
      AND to_status = NEW.status
  ) THEN
    RAISE EXCEPTION 'Invalid subscription transition from % to %', OLD.status, NEW.status;
  END IF;

  -- Prevent ACTIVE + cancelledAt invariant violation
  IF NEW.status = 'ACTIVE' AND NEW."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Subscription cannot be ACTIVE if cancelledAt is set';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop old trigger and create new one
DROP TRIGGER IF EXISTS trg_validate_subscription_transition ON "BillingSubscription";
CREATE TRIGGER trg_enforce_subscription_transition
BEFORE UPDATE ON "BillingSubscription"
FOR EACH ROW
EXECUTE FUNCTION enforce_subscription_transition();

-- -------------------------------------------------------------------------
-- PART 5: Schema drift fixes
-- -------------------------------------------------------------------------

-- The migration 20260518 used "ADD COLUMN IF EXISTS" (a no-op / error).
-- Fix: use correct syntax. These are idempotent.
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "gracePeriodEndsAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "lastPaymentAttemptAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "usageSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "renewalDate" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "canceledAt" timestamptz;

-- providerSubscriptionId was dropped in 20260518 but is used by changeSubscriptionPlan.
-- Re-add it as optional (nullable).
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "providerSubscriptionId" text;

-- Add BillingWebhookEvent.createdAt for consistency (alias of receivedAt for queries)
-- Already exists as receivedAt — no action needed, but add an index on processing state
CREATE INDEX IF NOT EXISTS "WebhookProcessingState_status_createdAt_idx"
  ON "WebhookProcessingState" (status, "createdAt");

CREATE INDEX IF NOT EXISTS "WebhookProcessingState_lockedAt_idx"
  ON "WebhookProcessingState" ("lockedAt")
  WHERE status = 'CLAIMED';

-- -------------------------------------------------------------------------
-- PART 8: Immutability — BillingWebhookEvent is append-only
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_webhook_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'BillingWebhookEvent is append-only. Updates are forbidden.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_webhook_event_mutation ON "BillingWebhookEvent";
CREATE TRIGGER trg_prevent_webhook_event_mutation
BEFORE UPDATE ON "BillingWebhookEvent"
FOR EACH ROW
EXECUTE FUNCTION prevent_webhook_event_mutation();

-- -------------------------------------------------------------------------
-- PART 8: Immutability — TransactionalEmailOutbox rows are immutable after SENT
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_sent_email_mutation()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'SENT' THEN
    RAISE EXCEPTION 'TransactionalEmailOutbox rows are immutable after SENT status.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_sent_email_mutation ON "TransactionalEmailOutbox";
CREATE TRIGGER trg_prevent_sent_email_mutation
BEFORE UPDATE ON "TransactionalEmailOutbox"
FOR EACH ROW
EXECUTE FUNCTION prevent_sent_email_mutation();

-- -------------------------------------------------------------------------
-- PART 9: Partial unique index — only one ACTIVE subscription per user
-- -------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS "BillingSubscription_userId_active_uidx"
  ON "BillingSubscription" ("userId")
  WHERE status = 'ACTIVE';

-- -------------------------------------------------------------------------
-- Additional indexes for monitoring queries
-- -------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS "BillingSubscription_status_renewalDate_idx"
  ON "BillingSubscription" (status, "renewalDate")
  WHERE status = 'ACTIVE';
