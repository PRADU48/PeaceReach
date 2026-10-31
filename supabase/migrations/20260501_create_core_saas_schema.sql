CREATE TABLE IF NOT EXISTS "User" (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  "passwordHash" text,
  "currentPlanId" text,
  "subscriptionStatus" text,
  "subscriptionExpiresAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "Template" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  name text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  "isDefault" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "Campaign" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  name text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL,
  "scheduledAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "Recipient" (
  id text PRIMARY KEY,
  "campaignId" text NOT NULL REFERENCES "Campaign"(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text,
  company text,
  status text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "FollowUp" (
  id text PRIMARY KEY,
  "campaignId" text NOT NULL REFERENCES "Campaign"(id) ON DELETE CASCADE,
  step integer NOT NULL,
  "delayDays" integer NOT NULL,
  subject text NOT NULL,
  message text NOT NULL
);

CREATE TABLE IF NOT EXISTS "SmtpAccount" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  host text NOT NULL,
  port integer NOT NULL,
  username text NOT NULL,
  "encryptedPassword" text NOT NULL,
  "fromEmail" text NOT NULL,
  secure boolean NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "PaymentSession" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "razorpayOrderId" text NOT NULL UNIQUE,
  "planId" text,
  amount integer NOT NULL,
  currency text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "Payment" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "razorpayOrderId" text,
  "razorpayPaymentId" text UNIQUE,
  "razorpaySignature" text,
  "planId" text,
  amount integer NOT NULL,
  currency text NOT NULL,
  status text NOT NULL,
  method text,
  notes text,
  error text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "EmailJob" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "campaignId" text NOT NULL REFERENCES "Campaign"(id) ON DELETE CASCADE,
  "recipientId" text NOT NULL REFERENCES "Recipient"(id) ON DELETE CASCADE,
  step integer NOT NULL,
  "subjectSnapshot" text NOT NULL,
  "messageSnapshot" text NOT NULL,
  "sendAt" timestamptz NOT NULL,
  status text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  "sentAt" timestamptz,
  "providerId" text,
  error text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "EmailLog" (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "campaignId" text NOT NULL REFERENCES "Campaign"(id) ON DELETE CASCADE,
  "recipientId" text REFERENCES "Recipient"(id) ON DELETE SET NULL,
  step integer NOT NULL,
  "toEmail" text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL,
  "providerId" text,
  error text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "Template_userId_createdAt_idx"
  ON "Template" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "Campaign_userId_createdAt_idx"
  ON "Campaign" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "Campaign_userId_status_idx"
  ON "Campaign" ("userId", status);

CREATE INDEX IF NOT EXISTS "Recipient_campaignId_createdAt_idx"
  ON "Recipient" ("campaignId", "createdAt");

CREATE INDEX IF NOT EXISTS "FollowUp_campaignId_step_idx"
  ON "FollowUp" ("campaignId", step);

CREATE INDEX IF NOT EXISTS "SmtpAccount_userId_createdAt_idx"
  ON "SmtpAccount" ("userId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "SmtpAccount_userId_fromEmail_key"
  ON "SmtpAccount" ("userId", "fromEmail");

CREATE INDEX IF NOT EXISTS "PaymentSession_userId_createdAt_idx"
  ON "PaymentSession" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "Payment_userId_createdAt_idx"
  ON "Payment" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "Payment_userId_status_planId_idx"
  ON "Payment" ("userId", status, "planId");

CREATE INDEX IF NOT EXISTS "EmailJob_campaignId_status_sendAt_idx"
  ON "EmailJob" ("campaignId", status, "sendAt");

CREATE INDEX IF NOT EXISTS "EmailJob_userId_status_sendAt_idx"
  ON "EmailJob" ("userId", status, "sendAt");

CREATE INDEX IF NOT EXISTS "EmailLog_campaignId_createdAt_idx"
  ON "EmailLog" ("campaignId", "createdAt");

CREATE INDEX IF NOT EXISTS "EmailLog_userId_status_createdAt_idx"
  ON "EmailLog" ("userId", status, "createdAt");
