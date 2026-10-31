ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "promoCodeUsed" text,
  ADD COLUMN IF NOT EXISTS "promoCodeUsedAt" timestamptz;

CREATE INDEX IF NOT EXISTS "User_promoCodeUsed_idx"
  ON "User" ("promoCodeUsed");
