-- Ensure manual/legacy modes cannot keep indefinite paid entitlement.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'BillingSubscription_manual_entitlement_required_ck'
  ) THEN
    ALTER TABLE "BillingSubscription"
      ADD CONSTRAINT "BillingSubscription_manual_entitlement_required_ck"
      CHECK (
        "subscriptionMode" NOT IN ('manual_prepaid', 'legacy_local_only')
        OR "manualEntitlementExpiresAt" IS NOT NULL
      ) NOT VALID;
  END IF;
END
$$;

