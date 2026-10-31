ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "termsAcceptedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "legalVersion" text;
