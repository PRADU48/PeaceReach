CREATE TABLE IF NOT EXISTS "CampaignFeatureConfig" (
  "campaignId" text PRIMARY KEY,
  config text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "WarmupEvent" (
  id text PRIMARY KEY,
  "userId" text NOT NULL,
  "fromEmail" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "WarmupEvent_userId_fromEmail_createdAt_idx"
  ON "WarmupEvent" ("userId", "fromEmail", "createdAt");

CREATE TABLE IF NOT EXISTS "FeatureWorkspace" (
  "userId" text PRIMARY KEY,
  data text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "RateLimitBucket" (
  key text PRIMARY KEY,
  count integer NOT NULL,
  "resetAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "RateLimitBucket_resetAt_idx"
  ON "RateLimitBucket" ("resetAt");
