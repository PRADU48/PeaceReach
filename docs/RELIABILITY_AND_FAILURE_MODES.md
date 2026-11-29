# Reliability and Failure Modes

## 1. Database Connectivity & Circuit Breaker (`lib/db.ts`)

- **Retries:** Transient connection/DNS/timeout errors are retried up to `DB_RETRY_ATTEMPTS` (default `3`) with exponential backoff (`DB_RETRY_BASE_DELAY_MS`, `DB_RETRY_MAX_DELAY_MS`).
- **Circuit Breaker:** Consecutive failures beyond `DB_CIRCUIT_FAILURE_THRESHOLD` open the circuit for `DB_CIRCUIT_OPEN_MS`, failing fast rather than exhausting connection pools.
- **Health Endpoints:** `/api/health/live` (liveness), `/api/health/ready` (readiness, sanitized for public callers), `/api/health` (DB circuit state), `/api/db/health` (detailed, `CRON_SECRET`-protected).

## 2. Queue Locking, Leases & Recovery

- **Double-Dispatch Prevention:** `claim_due_email_jobs` RPC uses `FOR UPDATE SKIP LOCKED` so concurrent worker invocations never claim the same `EmailJob` row.
- **Worker Leases (`QueueWorkerLease`):** `launchCampaignQueue`, `recoverEmailQueueJobs`, and `processPendingWebhookEvents` acquire short-lived leases to avoid overlapping runs.
- **Stuck Job Recovery (`lib/queue-recovery.ts`):** Jobs stuck in `PROCESSING` for `> 15 minutes` are reclaimed to `PENDING` (if `attempts < 3`) or marked `FAILED` (with a corresponding `"EmailLog"` entry) if `attempts >= 3`.
- **Suppression & Campaign Cancellation:** Recovery sweeps cancel `PENDING` jobs whose campaign is inactive or whose recipient is suppressed/unsubscribed.

## 3. Billing Webhook Reliability

- Webhooks are persisted to `"BillingWebhookEvent"` (`202 Accepted`) before processing so transient downstream failures do not lose events.
- Failed webhook processing retries with exponential backoff up to 8 attempts.

## 4. Backup & Recovery Procedures (Not Executed)

> **Status: NOT VERIFIED** — No live database backup restoration was performed.

1. **Automated Backups:** Rely on Supabase Point-in-Time Recovery (PITR) or daily snapshots (configured by buyer on Supabase Pro+).
2. **Recovery Procedure:** Restore snapshot to a staging Supabase project -> run `npm run check:db` -> verify row counts in `"User"`, `"BillingSubscription"`, `"EmailJob"` -> run `POST /api/admin/queue/recover` to clear any in-flight `PROCESSING` jobs from before the snapshot.
