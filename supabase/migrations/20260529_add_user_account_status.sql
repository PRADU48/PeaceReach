-- Add explicit account lifecycle fields to User table
ALTER TABLE "User" 
  ADD COLUMN "accountStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "disabledAt" TIMESTAMP WITH TIME ZONE,
  ADD COLUMN "deletedAt" TIMESTAMP WITH TIME ZONE,
  ADD COLUMN "deletionReason" TEXT;

-- Restrict accountStatus to valid values
ALTER TABLE "User"
  ADD CONSTRAINT check_account_status 
  CHECK ("accountStatus" IN ('ACTIVE', 'DISABLED', 'SOFT_DELETED'));
