ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "trialActive" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "trialStartedAt" timestamptz;
