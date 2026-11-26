-- ============================================================================
-- Migration: Enable Row Level Security (RLS) on all server-managed,
-- billing, auth, ops, and PascalCase user-owned tables in public schema.
--
-- Rationale:
--   Supabase exposes all tables in the `public` schema via PostgREST to the
--   `anon` and `authenticated` roles unless RLS is enabled. PeaceReach's
--   Next.js backend accesses these tables exclusively via `pg` (DATABASE_URL)
--   or `SUPABASE_SERVICE_ROLE_KEY`, both of which bypass RLS.
--   Enabling RLS with default-deny (no permissive `anon`/`authenticated`
--   policies) prevents unauthorized direct PostgREST access without affecting
--   legitimate server-side operations.
--
-- Reversible:
--   To roll back, run `ALTER TABLE public."<TableName>" DISABLE ROW LEVEL SECURITY;`
-- ============================================================================

DO $$
DECLARE
  target_table TEXT;
  tables_to_lock TEXT[] := ARRAY[
    -- Core SaaS user-owned tables (server-side pg / service_role only)
    'User',
    'Template',
    'Campaign',
    'Recipient',
    'FollowUp',
    'SmtpAccount',
    'PaymentSession',
    'Payment',
    'EmailJob',
    'EmailLog',
    'PasswordResetToken',
    'SuppressionEntry',
    'UnsubscribeToken',
    'SenderReputation',
    'UsageEvent',
    'CampaignFeatureConfig',
    'WarmupEvent',
    'FeatureWorkspace',
    'UserAuthState',
    'DailyUsageCounter',
    'EmailSend',
    'AnalyticsRollup',
    -- Billing & RBAC tables
    'UserRole',
    'AdminAuditLog',
    'AdminActionLog',
    'BillingOrder',
    'BillingSubscription',
    'BillingInvoice',
    'BillingPayment',
    'BillingWebhookEvent',
    'BillingAuditLog',
    'WebhookProcessingState',
    'SubscriptionTransitionLog',
    'SubscriptionTransitionRules',
    'billing_provider_plans',
    -- System, security, cron, and ops tables
    'SecurityNonce',
    'SecurityEvent',
    'QueueWorkerLease',
    'OperationalMetric',
    'SystemEvent',
    'RateLimitBucket',
    'TransactionalEmailOutbox',
    'CronRunLog',
    'system_config',
    'BetaSeatAllocation',
    'app_error_events',
    'OpsWorkerExecution',
    'OpsQueueDiagnostics',
    'OpsLeaseTimeline',
    'OpsSecurityEvent',
    'OpsIncident',
    'OpsBetaSeatAnalytics'
  ];
BEGIN
  FOREACH target_table IN ARRAY tables_to_lock LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = target_table
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', target_table);
    END IF;
  END LOOP;
END $$;
