ALTER TABLE "BillingSubscription"
  ADD COLUMN IF NOT EXISTS "providerCustomerId" text;

CREATE UNIQUE INDEX IF NOT EXISTS "BillingSubscription_providerSubscriptionId_uq_not_null"
  ON "BillingSubscription" ("providerSubscriptionId")
  WHERE "providerSubscriptionId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "BillingSubscription_provider_idx"
  ON "BillingSubscription" ("providerStatus");

CREATE INDEX IF NOT EXISTS "BillingSubscription_workspace_status_period_idx"
  ON "BillingSubscription" ("userId", status, "currentPeriodEnd");
