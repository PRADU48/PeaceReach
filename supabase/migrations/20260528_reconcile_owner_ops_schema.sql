-- Reconcile schema drift for owner ops rollout and beta seat tracking.
-- Safe for repeated execution.

CREATE TABLE IF NOT EXISTS system_config (
  id integer PRIMARY KEY CHECK (id = 1),
  registration_mode text NOT NULL DEFAULT 'OPEN' CHECK (registration_mode IN ('OPEN', 'WAITLIST', 'CLOSED')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE system_config
  ADD COLUMN IF NOT EXISTS queue_processing_paused boolean NOT NULL DEFAULT false;

ALTER TABLE system_config
  ADD COLUMN IF NOT EXISTS smtp_sends_disabled boolean NOT NULL DEFAULT false;

INSERT INTO system_config (id, registration_mode, queue_processing_paused, smtp_sends_disabled, updated_at)
VALUES (1, 'OPEN', false, false, NOW())
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF to_regclass('public."BetaSeatAllocation"') IS NULL AND to_regclass('public.betaseatallocation') IS NOT NULL THEN
    ALTER TABLE public.betaseatallocation RENAME TO "BetaSeatAllocation";
  END IF;

  IF to_regclass('public."BetaSeatAllocation"') IS NULL AND to_regclass('public.beta_seat_allocation') IS NOT NULL THEN
    ALTER TABLE public.beta_seat_allocation RENAME TO "BetaSeatAllocation";
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "BetaSeatAllocation" (
  id text PRIMARY KEY,
  "userId" text NOT NULL UNIQUE REFERENCES "User"(id) ON DELETE CASCADE,
  email text NOT NULL,
  "isOverride" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE "BetaSeatAllocation"
  ADD COLUMN IF NOT EXISTS "isOverride" boolean NOT NULL DEFAULT false;

ALTER TABLE "BetaSeatAllocation"
  ADD COLUMN IF NOT EXISTS "createdAt" timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS "BetaSeatAllocation_createdAt_idx"
  ON "BetaSeatAllocation" ("createdAt");
