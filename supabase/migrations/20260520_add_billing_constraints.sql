-- Add billing constraints and indexes

CREATE UNIQUE INDEX IF NOT EXISTS "BillingOrder_pending_uidx" 
ON "BillingOrder" ("userId", "planId", "billingCycle") 
WHERE status = 'PENDING';

ALTER TABLE "BillingInvoice" DROP CONSTRAINT IF EXISTS "BillingInvoice_providerPaymentId_key";
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_providerPaymentId_key" UNIQUE ("providerPaymentId");

CREATE INDEX IF NOT EXISTS "BillingWebhookEvent_status_receivedAt_idx" 
ON "BillingWebhookEvent" ("processingStatus", "receivedAt");

CREATE INDEX IF NOT EXISTS "SecurityNonce_expiresAt_idx" 
ON "SecurityNonce" ("expiresAt");
