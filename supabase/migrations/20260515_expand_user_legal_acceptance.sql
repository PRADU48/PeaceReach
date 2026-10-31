ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "legalAcceptanceState" text,
  ADD COLUMN IF NOT EXISTS "privacyAcceptedAt" timestamptz;
