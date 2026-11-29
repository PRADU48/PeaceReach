# Database Schema and Relationships

## 1. Schema Management Approach

- **Migration Source of Truth:** 50 SQL migration files in `supabase/migrations/` (`20260501_create_core_saas_schema.sql` through `20260707_email_events_provider_event_id_unique.sql`).
- **Drizzle Status:** `lib/db.ts` defines Drizzle `pgTable` mappings and `drizzle-orm` is installed, but `drizzle-kit` is not configured (`no drizzle.config.*`) and runtime queries execute through `pg.Pool` (`lib/db.ts`) and the `dbClient` facade (`lib/drizzle-client.ts`).
- **Row Level Security (RLS):** Migration `20260706_enable_rls_all_server_tables.sql` enables default-deny RLS on all 50+ server-managed PascalCase and operational tables so `anon`/`authenticated` PostgREST roles cannot access them directly. Server code bypasses RLS via direct `DATABASE_URL` (`pg`) or `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Core Entity Groups

### Identity, Auth & RBAC
- `"User"` — Core user record (`id`, `email`, `passwordHash`, `currentPlanId`, `subscriptionStatus`, `subscriptionExpiresAt`, `legalAcceptanceState`, `legalVersion`, `trialActive`, etc.).
- `"UserAuthState"` — Tracks `sessionVersion` for immediate JWT session invalidation.
- `"UserRole"` — RBAC role assignments (`USER`, `SUPPORT`, `ADMIN`, `SUPER_ADMIN`).
- `"PasswordResetToken"` — Hashed/timed password reset tokens.
- `"BetaSeatAllocation"` / `"beta_access"` — Free beta seat tracking and plan sync (`20260703`, `20260704`).

### Outreach, Inboxes & Queue
- `"SmtpAccount"` — User-owned Gmail OAuth or custom SMTP credentials (`encryptedPassword` encrypted via AES-256-GCM).
- `"Template"` — Reusable email templates scoped by `userId`.
- `"Campaign"` — Outreach campaigns (`status`: `DRAFT`, `SCHEDULED`, `RUNNING`, `COMPLETED`, `FAILED`).
- `"Recipient"` — Campaign recipients (`email`, `status`, `firstName`, `company`, etc.).
- `"FollowUp"` — Multi-step follow-up definitions (`step`, `delayDays`, `subject`, `body`).
- `"EmailJob"` — Queue items (`status`: `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `CANCELED`; `sendAt`, `attempts`, `error`).
- `"EmailLog"` — Immutable-style send/delivery log (`providerId`, `deliveryStatus`, `error`).
- `email_events` — Delivery/open/click/bounce events with partial unique index `email_events_provider_event_id_uidx` (`20260707`).

### Deliverability & Compliance
- `"SuppressionEntry"` — Per-user suppressed emails (bounces, unsubscribes, manual blocks).
- `"UnsubscribeToken"` — Signed/tracked opt-out tokens (`usedAt` timestamp).
- `"SenderReputation"` — Per-user bounce/complaint metrics and auto-pause flags.
- `"WarmupEvent"` / `"DailyUsageCounter"` / `"UsageEvent"` — Daily send quota and warmup tracking.

### Billing & Webhooks
- `"BillingOrder"`, `"BillingSubscription"`, `"BillingInvoice"`, `"BillingPayment"` — Normalized Razorpay billing state (`provider_backed` vs `manual_prepaid` modes).
- `"BillingWebhookEvent"`, `"WebhookProcessingState"` — Idempotent webhook ingestion and retry queue.
- `"BillingAuditLog"`, `"SubscriptionTransitionLog"`, `"SubscriptionTransitionRules"` — State-machine audit trail.
- `billing_provider_plans` — Cached mapping of internal plan IDs (`lite`, `starter`) to Razorpay `plan_id`s (`20260702`).

### Operations & Security
- `"QueueWorkerLease"` — Distributed lease table preventing overlapping cron/worker runs.
- `"RateLimitBucket"` — PostgreSQL-backed sliding/fixed window rate limits (with in-memory fallback in dev).
- `"CronRunLog"`, `"AdminAuditLog"`, `"OperationalMetric"`, `app_error_events`, `"SecurityEvent"`, `"SecurityNonce"`.
