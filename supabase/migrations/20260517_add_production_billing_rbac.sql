CREATE TABLE IF NOT EXISTS "UserRole" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  role text NOT NULL,
  "grantedByUserId" text REFERENCES "User"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserRole_userId_role_key"
  ON "UserRole" ("userId", role);

CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
  id text PRIMARY KEY,
  "actorUserId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "targetUserId" text REFERENCES "User"(id) ON DELETE SET NULL,
  action text NOT NULL,
  "entityType" text NOT NULL,
  "entityId" text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "requestId" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "AdminAuditLog_actor_createdAt_idx"
  ON "AdminAuditLog" ("actorUserId", "createdAt");

CREATE TABLE IF NOT EXISTS "BillingOrder" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "planId" text NOT NULL,
  "billingCycle" text NOT NULL,
  amount integer NOT NULL,
  currency text NOT NULL,
  "providerSubscriptionId" text UNIQUE,
  "providerPlanId" text NOT NULL,
  status text NOT NULL,
  kind text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BillingOrder_userId_createdAt_idx"
  ON "BillingOrder" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "BillingSubscription" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "currentPlanId" text NOT NULL,
  "billingCycle" text NOT NULL,
  "providerSubscriptionId" text NOT NULL UNIQUE,
  "providerPlanId" text NOT NULL,
  "internalOrderId" text NOT NULL UNIQUE REFERENCES "BillingOrder"(id) ON DELETE CASCADE,
  status text NOT NULL,
  "providerStatus" text,
  "cancelAtPeriodEnd" boolean NOT NULL DEFAULT false,
  "currentPeriodStart" timestamptz,
  "currentPeriodEnd" timestamptz,
  "renewsAt" timestamptz,
  "trialStartsAt" timestamptz,
  "trialEndsAt" timestamptz,
  "cancelledAt" timestamptz,
  "expiredAt" timestamptz,
  "pastDueSince" timestamptz,
  "nextRetryAt" timestamptz,
  "failedPaymentRetryCount" integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BillingSubscription_userId_status_idx"
  ON "BillingSubscription" ("userId", status);

CREATE TABLE IF NOT EXISTS "BillingInvoice" (
  id text PRIMARY KEY,
  "subscriptionId" text NOT NULL REFERENCES "BillingSubscription"(id) ON DELETE CASCADE,
  "internalOrderId" text REFERENCES "BillingOrder"(id) ON DELETE SET NULL,
  "providerInvoiceId" text UNIQUE,
  "providerPaymentId" text UNIQUE,
  "amountDue" integer NOT NULL,
  "amountPaid" integer NOT NULL DEFAULT 0,
  currency text NOT NULL,
  status text NOT NULL,
  "billingReason" text,
  "dueAt" timestamptz,
  "paidAt" timestamptz,
  "failedAt" timestamptz,
  "attemptCount" integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BillingInvoice_subscription_status_idx"
  ON "BillingInvoice" ("subscriptionId", status, "createdAt");

CREATE TABLE IF NOT EXISTS "BillingPayment" (
  id text PRIMARY KEY,
  "subscriptionId" text NOT NULL REFERENCES "BillingSubscription"(id) ON DELETE CASCADE,
  "invoiceId" text REFERENCES "BillingInvoice"(id) ON DELETE SET NULL,
  "internalOrderId" text REFERENCES "BillingOrder"(id) ON DELETE SET NULL,
  "providerPaymentId" text NOT NULL UNIQUE,
  "providerOrderId" text,
  amount integer NOT NULL,
  currency text NOT NULL,
  status text NOT NULL,
  method text,
  "errorCode" text,
  "errorDescription" text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BillingPayment_subscription_status_idx"
  ON "BillingPayment" ("subscriptionId", status, "createdAt");

CREATE TABLE IF NOT EXISTS "BillingWebhookEvent" (
  id text PRIMARY KEY,
  provider text NOT NULL,
  "eventType" text NOT NULL,
  "providerEventId" text,
  "idempotencyKey" text NOT NULL UNIQUE,
  signature text,
  "requestId" text,
  payload jsonb NOT NULL,
  "processingStatus" text NOT NULL,
  "processingAttempts" integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
  "lastError" text,
  "deadLetteredAt" timestamptz,
  "processedAt" timestamptz,
  "lockedAt" timestamptz,
  "receivedAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

