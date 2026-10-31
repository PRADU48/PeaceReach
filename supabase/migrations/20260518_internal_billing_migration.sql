ALTER TABLE "BillingSubscription" DROP COLUMN IF EXISTS "providerSubscriptionId";
ALTER TABLE "BillingSubscription" DROP COLUMN IF EXISTS "providerPlanId";
ALTER TABLE "BillingSubscription" DROP COLUMN IF EXISTS "providerStatus";
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "gracePeriodEndsAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "lastPaymentAttemptAt" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "usageSnapshot" jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "renewalDate" timestamptz;
ALTER TABLE "BillingSubscription" ADD COLUMN IF NOT EXISTS "canceledAt" timestamptz;

ALTER TABLE "BillingOrder" DROP COLUMN IF EXISTS "providerSubscriptionId";
ALTER TABLE "BillingOrder" DROP COLUMN IF EXISTS "providerPlanId";

CREATE INDEX IF NOT EXISTS "idx_billing_sub_user_status" ON "BillingSubscription" ("userId", status);
CREATE INDEX IF NOT EXISTS "idx_billing_sub_renewal" ON "BillingSubscription" ("renewalDate") WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS "idx_billing_invoice_status" ON "BillingInvoice" (status, "dueAt");
CREATE INDEX IF NOT EXISTS "idx_billing_payment_ids" ON "BillingPayment" ("providerPaymentId", "internalOrderId");
CREATE INDEX IF NOT EXISTS "idx_billing_order_created" ON "BillingOrder" ("createdAt");
