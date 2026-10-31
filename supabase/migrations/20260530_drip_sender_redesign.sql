-- 20260530_drip_sender_redesign.sql
-- Migration to support database-driven scheduled drip sender

-- Section 1: SmtpAccount table updates
ALTER TABLE "SmtpAccount" DROP CONSTRAINT IF EXISTS "SmtpAccount_userId_key";
DROP INDEX IF EXISTS "SmtpAccount_userId_key";
DROP INDEX IF EXISTS "public.SmtpAccount_userId_key";

ALTER TABLE "SmtpAccount" 
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "nextSendAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS "lastSentAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "cooldownSeconds" INTEGER NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS "failureCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastError" TEXT;

-- Section 2: EmailJob table updates
ALTER TABLE "EmailJob"
  ADD COLUMN IF NOT EXISTS "smtpAccountId" TEXT REFERENCES "SmtpAccount"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "lockedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "lockToken" TEXT,
  ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "nextRetryAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS "lastError" TEXT;

-- Section 3: DailyUsageCounter table creation
CREATE TABLE IF NOT EXISTS "DailyUsageCounter" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "limit" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "DailyUsageCounter_userId_date_key" UNIQUE ("userId", "date")
);

-- Section 4: EmailSend table creation for duplicate send prevention
CREATE TABLE IF NOT EXISTS "EmailSend" (
  "id" TEXT PRIMARY KEY,
  "jobId" TEXT NOT NULL REFERENCES "EmailJob"(id) ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "recipientId" TEXT NOT NULL REFERENCES "Recipient"(id) ON DELETE CASCADE,
  "campaignId" TEXT NOT NULL REFERENCES "Campaign"(id) ON DELETE CASCADE,
  "step" INTEGER NOT NULL,
  "smtpAccountId" TEXT REFERENCES "SmtpAccount"(id) ON DELETE SET NULL,
  "providerMessageId" TEXT,
  "sentAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "EmailSend_jobId_step_key" UNIQUE ("jobId", "step"),
  CONSTRAINT "EmailSend_campaign_recipient_step_key" UNIQUE ("campaignId", "recipientId", "step")
);

-- Section 5: CronRunLog table creation for observability
CREATE TABLE IF NOT EXISTS "CronRunLog" (
  "id" TEXT PRIMARY KEY,
  "route" TEXT NOT NULL,
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "endedAt" TIMESTAMPTZ,
  "status" TEXT NOT NULL, -- 'RUNNING', 'COMPLETED', 'FAILED'
  "jobsClaimed" INTEGER DEFAULT 0,
  "jobsSent" INTEGER DEFAULT 0,
  "jobsFailed" INTEGER DEFAULT 0,
  "error" TEXT
);

-- Section 6: Indexes for hot execution paths
CREATE INDEX IF NOT EXISTS "EmailJob_drip_due_idx" 
  ON "EmailJob" ("status", "sendAt", "nextRetryAt") 
  WHERE "status" = 'PENDING';

CREATE INDEX IF NOT EXISTS "EmailJob_drip_stuck_idx" 
  ON "EmailJob" ("status", "lockedAt") 
  WHERE "status" = 'PROCESSING';

CREATE INDEX IF NOT EXISTS "SmtpAccount_drip_cooldown_idx" 
  ON "SmtpAccount" ("status", "nextSendAt");

CREATE INDEX IF NOT EXISTS "DailyUsageCounter_drip_lookup_idx"
  ON "DailyUsageCounter" ("userId", "date");

CREATE INDEX IF NOT EXISTS "EmailSend_drip_lookup_idx"
  ON "EmailSend" ("userId", "recipientId", "campaignId", "step");
