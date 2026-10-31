CREATE TABLE IF NOT EXISTS "SystemEvent" (
  id text PRIMARY KEY,
  "eventType" text NOT NULL,
  "userId" text REFERENCES "User"(id) ON DELETE CASCADE,
  "metadata" jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "SystemEvent_eventType_idx" ON "SystemEvent" ("eventType");
CREATE INDEX IF NOT EXISTS "SystemEvent_createdAt_idx" ON "SystemEvent" ("createdAt");
CREATE INDEX IF NOT EXISTS "SystemEvent_userId_idx" ON "SystemEvent" ("userId");
