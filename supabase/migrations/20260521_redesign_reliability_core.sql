-- Redesign Reliability Core

-- Section 1: Webhook Event & Processing State

CREATE TABLE IF NOT EXISTS "WebhookProcessingState" (
  id text PRIMARY KEY,
  "eventId" text NOT NULL UNIQUE REFERENCES "BillingWebhookEvent"(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING',
  "lockedAt" timestamptz,
  "lockedBy" text,
  "attemptCount" integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- Seed WebhookProcessingState
INSERT INTO "WebhookProcessingState" ("id", "eventId", "status", "attemptCount", "nextAttemptAt")
SELECT 'wps_' || id, id, "processingStatus", "processingAttempts", "nextAttemptAt" 
FROM "BillingWebhookEvent"
ON CONFLICT DO NOTHING;

-- Remove processing fields from BillingWebhookEvent to make it an append-only event log
ALTER TABLE "BillingWebhookEvent" 
  DROP COLUMN IF EXISTS "processingStatus",
  DROP COLUMN IF EXISTS "processingAttempts",
  DROP COLUMN IF EXISTS "nextAttemptAt",
  DROP COLUMN IF EXISTS "lastError",
  DROP COLUMN IF EXISTS "deadLetteredAt",
  DROP COLUMN IF EXISTS "processedAt",
  DROP COLUMN IF EXISTS "lockedAt";

-- Section 2: Subscription Transition Log

CREATE TABLE IF NOT EXISTS "SubscriptionTransitionLog" (
  id text PRIMARY KEY,
  "subscriptionId" text NOT NULL REFERENCES "BillingSubscription"(id) ON DELETE CASCADE,
  "previousStatus" text,
  "targetStatus" text NOT NULL,
  reason text,
  "actorId" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

-- Section 3: DB-level Invariants

CREATE OR REPLACE FUNCTION validate_subscription_transition()
RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'ACTIVE' AND NEW."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Subscription cannot be ACTIVE if cancelledAt is set';
  END IF;
  
  -- Prevent multiple ACTIVE subscriptions per user
  IF NEW.status = 'ACTIVE' THEN
    IF EXISTS (
      SELECT 1 FROM "BillingSubscription"
      WHERE "userId" = NEW."userId"
      AND status = 'ACTIVE'
      AND id != NEW.id
    ) THEN
      RAISE EXCEPTION 'User already has an ACTIVE subscription';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_validate_subscription_transition ON "BillingSubscription";
CREATE TRIGGER trg_validate_subscription_transition
BEFORE UPDATE ON "BillingSubscription"
FOR EACH ROW
EXECUTE FUNCTION validate_subscription_transition();

-- Constraints
-- Note: BillingPayment_providerPaymentId_key is already unique by table definition but let's ensure it is explicitly a constraint if needed, or rely on the UNIQUE index.
-- Ensure we don't duplicate invoice, already has "providerPaymentId" UNIQUE in previous migration

-- Section 5: Email Outbox 

ALTER TABLE "TransactionalEmailOutbox"
  ADD COLUMN IF NOT EXISTS "lockedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "lockedBy" text;
