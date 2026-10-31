-- Reconcile EmailLog schema to add missing updatedAt column.
-- This column is required by the queue processor to track status changes and logs.
ALTER TABLE "EmailLog" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();
