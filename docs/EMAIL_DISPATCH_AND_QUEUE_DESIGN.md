# Email Dispatch and Queue Design

## 1. Queue Architecture

PaceReach uses PostgreSQL as its durable job queue (`"EmailJob"` table) coordinated by:
- **Job Enqueueing (`lib/campaign-queue.ts`):** `launchCampaignQueue(userId, campaignId)` acquires a per-campaign lease (`launch-${campaignId}`), filters recipients against `"SuppressionEntry"` in a single batch, and inserts `"EmailJob"` rows in 500-row chunks.
- **Job Claiming (`cloudflare-worker/src/index.ts` -> `claim_due_email_jobs` RPC):** The Cloudflare Worker cron runs every minute (`* * * * *`), calls the PostgreSQL RPC `claim_due_email_jobs` which uses `FOR UPDATE SKIP LOCKED` to atomically transition due `PENDING` jobs to `PROCESSING` without double-claiming across concurrent workers.
- **Worker-to-App Dispatch (`app/api/dispatch/send/route.ts`):** The worker posts each claimed job to `/api/dispatch/send` authenticated with `Authorization: Bearer <DISPATCH_WORKER_SECRET>` (checked via `timingSafeStringEqual`). The worker's own `/dispatch` HTTP endpoint is retired (`410 Gone`) to prevent split-brain execution.

## 2. Sending Providers

1. **Gmail OAuth 2.0 (`host = "gmail"` or `"gmail-api"`):**
   - Credentials (`accessToken`, `refreshToken`, `expiresAt`, Supabase session tokens) are stored AES-256-GCM encrypted in `"SmtpAccount"`.
   - `lib/mailer.ts` sends via the Gmail REST API (`gmail.googleapis.com`) and refreshes expired tokens via `lib/supabase-oauth.ts`.
2. **Custom SMTP (`lib/mailer.ts` + `lib/smtp-security.ts`):**
   - Password is encrypted at rest with AES-256-GCM (`lib/crypto.ts`).
   - Before connecting, `validateAndResolveSmtpTarget()` restricts ports to `25, 465, 587, 2525`, blocks private/loopback/link-local/metadata IPv4 & IPv6 CIDRs, performs DNS lookup to prevent DNS-rebinding SSRF, and enforces TLS (`rejectUnauthorized: true`).
   - Platform relay (`resend` / `pacereach-resend`) is explicitly blocked (`422 provider_not_allowed`) for campaign dispatch.

## 3. Throttling, Retries & Recovery

- **Per-User Leases & Quotas:** Plan limits (`lite`: 50/day, `starter`: 250/day, `free_beta`: `FREE_BETA_DAILY_SEND_CAP` default 25/day) and warmup limits (`lib/warmup-store.ts`) are enforced before dispatch.
- **Retries & Permanent Failures:** Permanent SMTP auth errors (`535`, `EAUTH`, `gmail_reconnect_required`) return `422 smtp_auth_failed` (`permanent: true`) so jobs are not endlessly retried. Transient errors trigger retry with `sendAt` backoff.
- **Stuck-Job Recovery (`lib/queue-recovery.ts`):** Runs via `/api/cron/queue-recovery` (and admin `/api/admin/queue/recover`), acquires a `QueueWorkerLease`, reclaims `PROCESSING` jobs older than 15 minutes (`attempts < 3` -> `PENDING`; `attempts >= 3` -> `FAILED` + `"EmailLog"` entry), and cancels `PENDING` jobs for inactive campaigns or suppressed/unsubscribed recipients.

## 4. Suppression & Unsubscribe

- `POST /api/webhooks/emails` (authenticated via `DELIVERABILITY_WEBHOOK_SECRET`) ingests bounce/complaint/open/click events idempotently via `email_events.provider_event_id`, adds bounced/unsubscribed addresses to `"SuppressionEntry"`, and cancels future `"EmailJob"` rows for that recipient.
- `GET/POST /api/unsubscribe` consumes `"UnsubscribeToken"` and records suppression.

> **Verification Note:** End-to-end live Gmail OAuth and live SMTP sending are **NOT VERIFIED** in this environment (no external credentials or mail servers).
