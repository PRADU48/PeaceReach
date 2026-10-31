-- Owner/DevOps Control Center schema for Render-aware operations.

CREATE TABLE IF NOT EXISTS "OpsWorkerExecution" (
  id TEXT PRIMARY KEY,
  "invokedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "completedAt" TIMESTAMPTZ,
  "durationMs" INTEGER,
  "triggerSource" TEXT NOT NULL,
  "coldStart" BOOLEAN NOT NULL DEFAULT false,
  "timedOut" BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL,
  "queueBatchSize" INTEGER NOT NULL DEFAULT 0,
  "emailBatchSize" INTEGER NOT NULL DEFAULT 0,
  "webhookBatchSize" INTEGER NOT NULL DEFAULT 0,
  "reconciliationBatchSize" INTEGER NOT NULL DEFAULT 0,
  "memoryRssMb" INTEGER,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS "OpsQueueDiagnostics" (
  id TEXT PRIMARY KEY,
  "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "queueName" TEXT NOT NULL,
  "readyDepth" INTEGER NOT NULL DEFAULT 0,
  "processingDepth" INTEGER NOT NULL DEFAULT 0,
  "deadDepth" INTEGER NOT NULL DEFAULT 0,
  "retryDepth" INTEGER NOT NULL DEFAULT 0,
  "oldestJobAgeSeconds" INTEGER,
  "drainEtaSeconds" INTEGER,
  "throughputPerMinute" NUMERIC(10,2),
  "stuckJobs" INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS "OpsLeaseTimeline" (
  id TEXT PRIMARY KEY,
  "workerKey" TEXT NOT NULL,
  "holderId" TEXT NOT NULL,
  "leaseAction" TEXT NOT NULL,
  "recordedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ,
  "leaseAgeMs" INTEGER,
  "forcedUnlock" BOOLEAN NOT NULL DEFAULT false,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS "OpsSecurityEvent" (
  id TEXT PRIMARY KEY,
  "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL,
  "actorUserId" TEXT,
  "ipAddress" TEXT,
  "sessionId" TEXT,
  "eventCode" TEXT NOT NULL,
  "eventMessage" TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS "OpsIncident" (
  id TEXT PRIMARY KEY,
  "openedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "resolvedAt" TIMESTAMPTZ,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  "runbookUrl" TEXT,
  "ownerUserId" TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS "OpsBetaSeatAnalytics" (
  id TEXT PRIMARY KEY,
  "capturedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "activeSeats" INTEGER NOT NULL,
  "remainingSeats" INTEGER NOT NULL,
  "waitlistCount" INTEGER NOT NULL DEFAULT 0,
  "signupAccepted" INTEGER NOT NULL DEFAULT 0,
  "signupRejected" INTEGER NOT NULL DEFAULT 0,
  "registrationMode" TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS "idx_ops_worker_execution_invoked_at" ON "OpsWorkerExecution" ("invokedAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_worker_execution_status" ON "OpsWorkerExecution" (status, "invokedAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_queue_diagnostics_queue_name_time" ON "OpsQueueDiagnostics" ("queueName", "capturedAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_lease_timeline_worker_time" ON "OpsLeaseTimeline" ("workerKey", "recordedAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_security_event_time" ON "OpsSecurityEvent" ("occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_security_event_category" ON "OpsSecurityEvent" (category, severity, "occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_incident_status" ON "OpsIncident" (status, severity, "openedAt" DESC);
CREATE INDEX IF NOT EXISTS "idx_ops_beta_seat_analytics_time" ON "OpsBetaSeatAnalytics" ("capturedAt" DESC);
