-- Production hotfix for billing lifecycle columns used by subscription creation,
-- reconciliation, and owner admin repair flows.
--
-- Keep this migration idempotent because a later billing hardening migration also
-- declares these columns. Production can be missing them if only earlier-dated
-- migrations have been applied.

ALTER TABLE "BillingSubscription"
  ADD COLUMN IF NOT EXISTS "subscriptionMode" text,
  ADD COLUMN IF NOT EXISTS "manualEntitlementExpiresAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "pendingPlanId" text,
  ADD COLUMN IF NOT EXISTS "cancelRequestedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "cancelEffectiveAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "reconciliationStatus" text;

UPDATE "BillingSubscription"
SET "subscriptionMode" = CASE
  WHEN "providerSubscriptionId" IS NULL THEN 'legacy_local_only'
  WHEN "providerSubscriptionId" LIKE 'sub_%' THEN 'provider_backed'
  ELSE 'invalid_provider_id'
END
WHERE "subscriptionMode" IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BillingSubscription_subscriptionMode_ck'
  ) THEN
    ALTER TABLE "BillingSubscription"
      ADD CONSTRAINT "BillingSubscription_subscriptionMode_ck"
      CHECK ("subscriptionMode" IN ('provider_backed', 'legacy_local_only', 'manual_prepaid', 'invalid_provider_id'));
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BillingSubscription_providerSubscriptionId_format_ck'
  ) THEN
    ALTER TABLE "BillingSubscription"
      ADD CONSTRAINT "BillingSubscription_providerSubscriptionId_format_ck"
      CHECK ("providerSubscriptionId" IS NULL OR "providerSubscriptionId" LIKE 'sub_%') NOT VALID;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS "BillingSubscription_provider_status_period_idx"
  ON "BillingSubscription" ("providerSubscriptionId", status, "currentPeriodEnd");

CREATE INDEX IF NOT EXISTS "BillingSubscription_mode_status_idx"
  ON "BillingSubscription" ("subscriptionMode", status);

CREATE INDEX IF NOT EXISTS "BillingSubscription_cancel_flags_idx"
  ON "BillingSubscription" ("cancelAtPeriodEnd", "cancelRequestedAt", "cancelEffectiveAt");
