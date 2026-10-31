-- Add TransactionalEmailOutbox

CREATE TABLE IF NOT EXISTS "TransactionalEmailOutbox" (
  id TEXT PRIMARY KEY,
  "toEmail" TEXT NOT NULL,
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  html TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ,
  "lastError" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "TransactionalEmailOutbox_status_idx" 
ON "TransactionalEmailOutbox" (status, "nextAttemptAt");
