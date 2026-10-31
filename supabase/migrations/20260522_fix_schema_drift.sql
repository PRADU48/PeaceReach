-- Fix schema drift: original migration used "ADD COLUMN IF EXISTS" (invalid syntax).
-- This migration corrects it with "ADD COLUMN IF NOT EXISTS".
-- Also fixes the providerSubscriptionId that was dropped but is still used by changeSubscriptionPlan.

ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "gracePeriodEndsAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "lastPaymentAttemptAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "usageSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "renewalDate" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "canceledAt" timestamptz;

-- providerSubscriptionId was dropped in 20260518 but is still referenced by
-- changeSubscriptionPlan() and runBillingReconciliation(). Re-add as nullable.
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "providerSubscriptionId" text;

-- Re-create indexes that may have failed due to the original syntax errors
CREATE INDEX IF NOT EXISTS "idx_billing_sub_user_status" ON "BillingSubscription" ("userId", status);
CREATE INDEX IF NOT EXISTS "idx_billing_sub_renewal" ON "BillingSubscription" ("renewalDate") WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS "idx_billing_invoice_status" ON "BillingInvoice" (status, "dueAt");
CREATE INDEX IF NOT EXISTS "idx_billing_payment_ids" ON "BillingPayment" ("providerPaymentId", "internalOrderId");
CREATE INDEX IF NOT EXISTS "idx_billing_order_created" ON "BillingOrder" ("createdAt");
