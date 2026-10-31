-- 20260702_create_billing_provider_plans.sql
-- Create table for storing provider-mapped plan IDs to avoid manual env config

CREATE TABLE IF NOT EXISTS "billing_provider_plans" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "provider" TEXT NOT NULL,
  "internal_plan_id" TEXT NOT NULL,
  "provider_plan_id" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "interval" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "billing_provider_plans_unique_mapping" UNIQUE ("provider", "internal_plan_id", "amount", "currency", "period", "interval"),
  CONSTRAINT "billing_provider_plans_unique_provider_plan" UNIQUE ("provider", "provider_plan_id")
);

CREATE INDEX IF NOT EXISTS "billing_provider_plans_provider_internal_plan_idx" ON "billing_provider_plans" ("provider", "internal_plan_id");
CREATE INDEX IF NOT EXISTS "billing_provider_plans_active_idx" ON "billing_provider_plans" ("active");

-- Insert migration version entry
INSERT INTO supabase_migrations.schema_migrations (version)
VALUES ('20260702_create_billing_provider_plans.sql')
ON CONFLICT (version) DO NOTHING;
