CREATE TABLE IF NOT EXISTS "BetaSeatAllocation" (
  id text PRIMARY KEY,
  "userId" text NOT NULL UNIQUE REFERENCES "User"(id) ON DELETE CASCADE,
  email text NOT NULL,
  "isOverride" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "BetaSeatAllocation_createdAt_idx"
  ON "BetaSeatAllocation" ("createdAt");
