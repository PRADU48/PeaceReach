CREATE TABLE IF NOT EXISTS "UsageEvent" (
  id text PRIMARY KEY,
  "userId" text NOT NULL,
  "campaignId" text,
  "recipientId" text,
  step integer,
  "eventType" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "UsageEvent_userId_createdAt_idx"
  ON "UsageEvent" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "UsageEvent_userId_eventType_createdAt_idx"
  ON "UsageEvent" ("userId", "eventType", "createdAt");
