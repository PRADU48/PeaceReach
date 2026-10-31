-- Phase 1: Database Stabilization (Performance Indexes)
-- Adding indexes for high-frequency queries to reduce Supabase free-tier load

-- Indexes for EmailJob processing
CREATE INDEX IF NOT EXISTS idx_emailjob_status_sendat ON "EmailJob"("status", "sendAt");
CREATE INDEX IF NOT EXISTS idx_emailjob_campaign_status ON "EmailJob"("campaignId", "status");
CREATE INDEX IF NOT EXISTS idx_emailjob_user_status ON "EmailJob"("userId", "status");

-- Indexes for Campaign management
CREATE INDEX IF NOT EXISTS idx_campaign_userid_createdat ON "Campaign"("userId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_campaign_status ON "Campaign"("status");

-- Indexes for Recipient tracking
CREATE INDEX IF NOT EXISTS idx_recipient_campaignid ON "Recipient"("campaignId");
CREATE INDEX IF NOT EXISTS idx_recipient_email ON "Recipient"("email");

-- Indexes for User and Billing
CREATE INDEX IF NOT EXISTS idx_user_subscription_status ON "User"("subscriptionStatus");
CREATE INDEX IF NOT EXISTS idx_billingsub_provider_sub_id ON "BillingSubscription"("providerSubscriptionId");
CREATE INDEX IF NOT EXISTS idx_billingorder_provider_sub_id ON "BillingOrder"("providerSubscriptionId");
CREATE INDEX IF NOT EXISTS idx_billingpayment_provider_payment_id ON "BillingPayment"("providerPaymentId");
CREATE INDEX IF NOT EXISTS idx_billinginvoice_provider_payment_id ON "BillingInvoice"("providerPaymentId");

-- Index for Usage Tracking
CREATE INDEX IF NOT EXISTS idx_usageevent_userid_createdat ON "UsageEvent"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS idx_emaillog_userid_createdat ON "EmailLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS idx_emaillog_campaign_status ON "EmailLog"("campaignId", "status");
