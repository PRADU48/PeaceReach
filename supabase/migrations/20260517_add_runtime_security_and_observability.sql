CREATE TABLE IF NOT EXISTS "UserAuthState" (
  "userId" text PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE,
  "sessionVersion" integer NOT NULL DEFAULT 1,
  "failedLoginCount" integer NOT NULL DEFAULT 0,
  "lockedUntil" timestamptz,
  "lastLoginAt" timestamptz,
  "lastLoginIp" text,
  "lastLoginUserAgent" text,
  "lastSeenAt" timestamptz,
  "lastSeenIp" text,
  "lastSeenUserAgent" text,
  "passwordChangedAt" timestamptz,
  "suspiciousLoginCount" integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "SecurityNonce" (
  id text PRIMARY KEY,
  scope text NOT NULL,
  "userId" text REFERENCES "User"(id) ON DELETE CASCADE,
  "nonceHash" text NOT NULL UNIQUE,
  "requestId" text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "expiresAt" timestamptz NOT NULL,
  "consumedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "SecurityNonce_scope_expiresAt_idx"
  ON "SecurityNonce" (scope, "expiresAt");

CREATE TABLE IF NOT EXISTS "SecurityEvent" (
  id text PRIMARY KEY,
  "userId" text REFERENCES "User"(id) ON DELETE SET NULL,
  "eventType" text NOT NULL,
  severity text NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "requestId" text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "SecurityEvent_eventType_createdAt_idx"
  ON "SecurityEvent" ("eventType", "createdAt");

CREATE INDEX IF NOT EXISTS "SecurityEvent_userId_createdAt_idx"
  ON "SecurityEvent" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "QueueWorkerLease" (
  "workerKey" text PRIMARY KEY,
  "holderId" text NOT NULL,
  "heartbeatAt" timestamptz NOT NULL DEFAULT now(),
  "expiresAt" timestamptz NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "QueueWorkerLease_expiresAt_idx"
  ON "QueueWorkerLease" ("expiresAt");

CREATE TABLE IF NOT EXISTS "OperationalMetric" (
  id text PRIMARY KEY,
  category text NOT NULL,
  name text NOT NULL,
  "metricType" text NOT NULL,
  value double precision NOT NULL,
  unit text,
  tags jsonb NOT NULL DEFAULT '{}'::jsonb,
  "requestId" text,
  "correlationId" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "OperationalMetric_category_name_createdAt_idx"
  ON "OperationalMetric" (category, name, "createdAt");
