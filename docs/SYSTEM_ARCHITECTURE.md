# System Architecture

## 1. Architectural Pattern

PaceReach is structured as a **modular monolith** in Next.js 15 App Router, paired with a **single-purpose Cloudflare Worker** (`cloudflare-worker/src/index.ts`) for 1-minute scheduled email queue polling and tracking/unsubscribe edge endpoints.

There are no microservices, Redis, Kafka, or BullMQ brokers. Concurrency, rate limiting, leases, and job queues are coordinated through PostgreSQL (`pg.Pool` and Supabase PostgREST).

## 2. Core Subsystems

1. **Web UI & Edge Middleware (`app/`, `components/`, `middleware.ts`)**
   - `middleware.ts` generates per-request CSP nonces, injects request/trace/correlation IDs, enforces `pacereach_session_v2` JWT verification on protected routes, enforces `ADMIN`/`SUPER_ADMIN` role checks on `/admin` and `/owner`, and sets `Cache-Control: private, no-store` on protected routes.
   - Public marketing, legal (`/terms`, `/privacy`, `/dpa`, `/subprocessors`, `/gmail-limited-use`, etc.), and auth pages (`/login`, `/signup`, `/forgot-password`, `/reset-password`) are served alongside authenticated app pages (`/dashboard`, `/campaigns`, `/inboxes`, `/templates`, `/history`, `/deliverability`, `/payments`, `/feature-center`, `/onboarding`).

2. **API Layer (`app/api/`)**
   - Wrapped with `withApiErrorHandling` (`lib/error-core.ts`) for structured JSON error responses and error event logging.
   - Authenticated routes use `requireApiAccess` (`lib/api-access.ts`), which verifies session JWT + `sessionVersion`, checks compliance lock status, optionally enforces legal acceptance (`requireLegal`) and active subscription entitlement (`requirePlan`).
   - Admin routes use `requireAdminForRoute` (`lib/admin-api.ts`) with CSRF validation, RBAC permission checks (`lib/rbac.ts`), and `AdminAuditLog` recording.

3. **Data Access Layer (`lib/db.ts`, `lib/drizzle-client.ts`, `lib/shared-persistence.ts`)**
   - `lib/db.ts` manages a resilient `pg.Pool` with retry classification, circuit breaker state (`getDatabaseRuntimeStatus`), and optional TLS CA configuration.
   - `lib/drizzle-client.ts` provides a Prisma-compatible query facade (`dbClient`) backed by parameterized `pg.Pool` queries, plus `dbClient.$transaction`.
   - In non-production environments without `DATABASE_URL`, `lib/local-store.ts` provides a JSON file-backed fallback (`.pacereach-local-store.json`) for local development/testing. Production fails closed when `DATABASE_URL` is missing.

4. **Email Dispatch & Queue (`lib/campaign-queue.ts`, `lib/queue-recovery.ts`, `lib/mailer.ts`, `cloudflare-worker/`)**
   - Campaign launch enqueues `EmailJob` rows in 500-row chunked inserts after filtering against `SuppressionEntry`.
   - Cloudflare Worker runs on a 1-minute cron (`* * * * *`), claims due `EmailJob` rows via `claim_due_email_jobs` RPC (`FOR UPDATE SKIP LOCKED`), and dispatches via `POST /api/dispatch/send` on the Next.js backend (authenticated with `DISPATCH_WORKER_SECRET`).
   - `lib/mailer.ts` sends via Gmail REST API (with OAuth token refresh) or Nodemailer SMTP (after SSRF validation in `lib/smtp-security.ts`).

5. **Billing & Entitlements (`lib/billing/`, `lib/entitlement-resolver.ts`, `lib/plan-limits.ts`)**
   - Supports Razorpay subscriptions (`lite` and `starter` plans) with webhook signature verification, idempotent `BillingWebhookEvent` queue ingestion, and state-machine transitions (`lib/billing/state-machine.ts`).
   - Entitlements resolve fail-closed (`0` daily quota if plan is unknown or subscription is inactive/expired).
