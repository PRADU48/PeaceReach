-- Deliverability: suppression, sender reputation, unsubscribe tokens, delivery tracking

CREATE TABLE IF NOT EXISTS "SuppressionEntry" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  email text NOT NULL,
  reason text NOT NULL,
  source text NOT NULL,
  "campaignId" text REFERENCES "Campaign"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "SuppressionEntry_userId_email_key"
  ON "SuppressionEntry" ("userId", email);

CREATE INDEX IF NOT EXISTS "SuppressionEntry_userId_createdAt_idx"
  ON "SuppressionEntry" ("userId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "UnsubscribeToken" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  email text NOT NULL,
  token text NOT NULL UNIQUE,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "UnsubscribeToken_token_idx"
  ON "UnsubscribeToken" (token);

CREATE TABLE IF NOT EXISTS "SenderReputation" (
  "userId" text PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE,
  "sendingDomain" text,
  "softBounceFlags" integer NOT NULL DEFAULT 0,
  "campaignsPausedAt" timestamptz,
  "campaignsPausedReason" text,
  "lastBounceRateCheckAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE "EmailLog"
  ADD COLUMN IF NOT EXISTS "deliveryStatus" text NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS "bounceType" text,
  ADD COLUMN IF NOT EXISTS "deliveryReason" text;

CREATE INDEX IF NOT EXISTS "EmailLog_userId_deliveryStatus_createdAt_idx"
  ON "EmailLog" ("userId", "deliveryStatus", "createdAt" DESC);
