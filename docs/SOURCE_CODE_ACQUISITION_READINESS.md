# PaceReach — Source Code Acquisition Readiness

> **Scope:** Source-code-only acquisition technical overview for **PaceReach** (`<repository-root>`).  
> **Important Disclosure:** This is a source-code-only handover. Live external services (Supabase PostgreSQL, Razorpay live checkout/webhooks, Google Cloud Gmail OAuth, Cloudflare Worker deployment, Cloudflare Turnstile, and SMTP delivery) have **not** been executed in a live production environment and remain **unverified** until provisioned by the buyer.

---

## 1. Product Architecture

PaceReach is a multi-tenant cold email outreach and deliverability SaaS platform engineered for serverless web hosting (Vercel) paired with a 1-minute edge cron dispatcher (Cloudflare Workers) and PostgreSQL (Supabase):

- **Public Marketing & Legal Surface:** Landing pages, pricing, FAQ, contact, and full legal/compliance documentation (`/terms`, `/privacy`, `/acceptable-use`, `/anti-spam`, `/billing-policy`, `/cookie-policy`, `/dpa`, `/gmail-limited-use`, `/refund-policy`, `/subprocessors`).
- **Authenticated SaaS Cockpit:** Dashboard, Inbox management (Gmail OAuth 2.0 + Custom SMTP), Campaign creation wizard (sequences, follow-ups, A/B subject/body testing, suppression filtering), Template manager, Deliverability diagnostics, History, Feature Center, Onboarding, and Payments.
- **Admin & Ops Console:** `/admin/*` and `/owner/*` routes protected by role-based access control (`ADMIN`, `SUPER_ADMIN`) for audit logs, billing reconciliation, compliance review, cron monitoring, queue inspection, and system health.

---

## 2. Technology Stack

| Layer | Technology | Version / Notes |
| :--- | :--- | :--- |
| **Framework & SSR** | Next.js (App Router + React Compiler) | `^15.3.1` (resolved `15.5.25` in lockfile), `output: "standalone"` |
| **UI Runtime** | React / React DOM | `^19.1.0` |
| **Language** | TypeScript | `^5.8.3` (`strict` mode) |
| **Styling** | Tailwind CSS v4 + Radix UI + Custom CSS Tokens | `app/globals.css` (10-30-60 warm-neutral + burgundy `#80142B` system) |
| **Charts** | Chart.js + `react-chartjs-2` | `^4.5.1` / `^5.3.1` |
| **Database & ORM** | PostgreSQL (`pg` pool) + Drizzle ORM | `pg ^8.20.0`, `drizzle-orm ^0.45.2`, 50 SQL migrations in `supabase/migrations/` |
| **Auth & Sessions** | `jose` + `jsonwebtoken` + `bcryptjs` | Stateless HS256 JWT (`pacereach_session_v2`) + DB `sessionVersion` |
| **Email Transport** | Gmail REST API (OAuth 2.0) + `nodemailer` | `nodemailer ^10.0.1` with SSRF CIDR/DNS validation |
| **Billing** | Razorpay REST API + HMAC-SHA256 Webhooks | Idempotent `BillingWebhookEvent` queue + state machine |
| **Edge Dispatcher** | Cloudflare Workers (`wrangler`) | `compatibility_date = "2024-12-01"`, `nodejs_compat`, cron `* * * * *` |
| **Validation & Observability** | Zod `^3.25.6` + Structured JSON Logger | `instrumentation.ts`, `app_error_events`, optional safe Sentry wrapper |

---

## 3. Major Implemented Modules

- **Authentication & RBAC:** `middleware.ts`, `lib/auth.ts`, `lib/auth-session-store.ts`, `lib/admin-access.ts`, `lib/rbac.ts`, `lib/page-auth.ts`.
- **Inbox & Mailer Security:** `lib/smtp-store.ts`, `lib/smtp-eligibility.ts`, `lib/smtp-security.ts`, `lib/mailer.ts`, `lib/gmail-oauth.ts`, `lib/crypto.ts`.
- **Campaigns, Queue & Deliverability:** `lib/campaign-queue.ts`, `lib/campaign-store.ts`, `lib/campaign-runtime.ts`, `lib/queue-ops.ts`, `lib/queue-recovery.ts`, `lib/deliverability.ts`, `lib/deliverability-store.ts`, `lib/compliance.ts`, `lib/warmup-store.ts`, `lib/warmup-guidance.ts`.
- **Billing & Entitlements:** `lib/billing/service.ts`, `lib/billing/state-machine.ts`, `lib/billing/policy.ts`, `lib/billing/razorpay-client.ts`, `lib/billing/plans.ts`, `lib/entitlement-resolver.ts`, `lib/plan-limits.ts`, `lib/payment-promotions.ts`.
- **Resilience & Rate Limiting:** `lib/db.ts` (pool + retry + circuit breaker), `lib/rate-limit.ts` (PostgreSQL `FOR UPDATE` buckets with in-memory fallback), `lib/error-core.ts`, `lib/request-guards.ts`.

---

## 4. API Architecture

The application exposes **66 App Router API route handlers** (`app/api/**/route.ts`) grouped by domain:
- **Auth & User:** `/api/auth/*`, `/api/me/*`, `/api/onboarding/progress`.
- **Inboxes:** `/api/inboxes` (`GET`, `POST`, `DELETE`), `/api/inboxes/test` (`POST`).
- **Campaigns & Templates:** `/api/campaigns/*` (`create`, `launch`, `check`, etc.), `/api/templates`, `/api/warmup`, `/api/deliverability/overview`.
- **Billing & Webhooks:** `/api/payments/*` (`create-order`, `verify`, `webhook`, `history`, `subscription/*`), `/api/webhooks/emails`, `/api/webhooks/delivery`, `/api/unsubscribe`.
- **Internal & Cron:** `/api/internal/worker`, `/api/cron/webhooks`, `/api/cron/queue-recovery`, `/api/cron/billing`, `/api/health/live`, `/api/health/ready`, `/api/health/ops-summary`.
- **Admin:** `/api/admin/*` and `/api/owner/*` (protected by `ADMIN` / `SUPER_ADMIN` role checks).

---

## 5. Database Architecture

- **Schema & Migrations:** 50 historical SQL migrations in `supabase/migrations/` (`20260501_create_core_saas_schema.sql` through `20260707_email_events_provider_event_id_unique.sql`) plus `supabase/config.toml`.
- **Row-Level Security (RLS):** Default-deny RLS policies enabled across server tables via `20260706_enable_rls_all_server_tables.sql`.
- **Query Layer:** Runtime queries execute through `lib/db.ts` (`pg.Pool` tuned for serverless transaction poolers on port `6543`) and `lib/drizzle-client.ts`.
- **Local Dev Fallback:** In non-production when `DATABASE_URL` is absent, `lib/local-store.ts` persists to `.pacereach-local-store.json`. Production mode fails closed if `DATABASE_URL` is missing.

---

## 6. Authentication & Security Architecture

- **Edge Middleware (`middleware.ts`):** Generates per-request cryptographic CSP nonces (`x-nonce`), trace headers (`x-request-id`, `x-trace-id`, `x-correlation-id`), strict security headers, and JWT verification on protected UI/API paths.
- **Session Revocation:** JWTs (`pacereach_session_v2`, HS256) embed `sessionVersion`, which is re-verified server-side against stored user state in `lib/auth.ts`.
- **CSRF Protection:** `enforceCsrfProtection` validates `Origin` headers on state-changing requests.
- **Credential Encryption:** SMTP passwords and Gmail OAuth refresh tokens are encrypted at rest with **AES-256-GCM** (`lib/crypto.ts`).
- **SSRF Protection:** `lib/smtp-security.ts` validates SMTP ports (`25, 465, 587, 2525`), blocks loopback/private/link-local/metadata IP ranges, and pins DNS resolution before `nodemailer` connects, with TLS `rejectUnauthorized: true` enforced.

---

## 7. Billing Implementation

- **Provider:** Razorpay REST API (`lib/billing/razorpay-client.ts`) with `PAYMENTS_ENABLED` fail-closed gating.
- **Webhooks:** `/api/payments/webhook` enforces a 128 KB payload cap, IP-based rate limiting, raw-body HMAC-SHA256 signature verification, and idempotent queueing into `BillingWebhookEvent`.
- **Entitlements:** `lib/entitlement-resolver.ts` and `lib/billing/policy.ts` enforce fail-closed zero quota for unknown/expired/past-due plans (`lite`: 1 inbox, 50/day, 1 active campaign; `starter`: 2 inboxes, 250/day, unlimited active campaigns).

---

## 8. Email Campaign & Queue Architecture

- **Launch:** `launchCampaignQueue` (`lib/campaign-queue.ts`) acquires a distributed launch lease, filters recipients against `suppression_list` in batches, validates plan entitlements and active campaign limits (`assertActiveCampaignLimit`), verifies sending inbox eligibility (`filterEligibleSendingAccounts` in `lib/smtp-eligibility.ts` supporting Gmail OAuth, `gmail-api`, and valid custom SMTP), and inserts `EmailJob` rows in 500-row chunks.
- **Dispatch:** `processDueQueue(2)` claims pending jobs using `QueueWorkerLease` + `FOR UPDATE SKIP LOCKED` with per-user leases, warmup ramp limits, and `sendAt` backoff.

---

## 9. Cloudflare Worker Architecture

- **Location:** `cloudflare-worker/src/index.ts`, `cloudflare-worker/wrangler.toml`.
- **Canonical Lane:** Runs on a 1-minute cron (`* * * * *`) and triggers `/api/internal/worker` (authenticated via `INTERNAL_WORKER_SECRET` / `CRON_SECRET`).
- **Retired Legacy Route:** Direct `POST /dispatch` returns `410 Gone` (`ROUTE_RETIRED`) to prevent split-brain execution.
- **Aligned Limits:** `wrangler.toml` (`BATCH_SIZE = "2"`, `MAX_RUNTIME_MS = "9000"`) matches `/api/internal/worker` (`maxDuration = 10`, `9000ms` timeout, `processDueQueue(2)`).

---

## 10. Automated Test Coverage & Build Verification

Locally executed and verified (using mocked providers and local fallbacks):
- `npm run validate` (`eslint .` + `tsc --noEmit`): **Passed (0 errors)**
- `npm run test:all` (10 suites: `test:billing`, `test:security`, `test:error-handling`, `test:db`, `test:hardening`, `test:buyer-readiness`, `test:phase1`, `test:queue-billing`, `test:security-hardening`, `test:worker`): **Passed**
- `npm run build` (`NODE_ENV=production next build`): **Passed** (103 App Router + 3 Pages Router routes)

---

## 11. Known Limitations & Unverified Third-Party Integrations

1. **Unverified Live Integrations:** Live PostgreSQL/Supabase migration execution (50 SQL files), live Razorpay checkout/webhooks, live Google OAuth consent/token refresh, live SMTP delivery, Cloudflare Turnstile verification, and Cloudflare Worker live deployment are **NOT VERIFIED** in this offline source-code package.
2. **Dependency Vulnerability Audit:** `npm run audit:deps` could not reach `registry.npmjs.org` in the offline environment (**NOT VERIFIED**).
3. **Throughput Bound:** `/api/internal/worker` is intentionally bounded to `BATCH_SIZE = 2` per minute (120 emails/hour) to stay within Vercel Hobby/Free 10-second `maxDuration` limits. Buyers scaling volume should move dispatch to a dedicated worker or Vercel Pro with higher `maxDuration`.
4. **In-Memory Rate Limit Fallback:** `lib/rate-limit.ts` falls back to per-process memory if PostgreSQL is unreachable; multi-instance serverless rate limiting requires reachable PostgreSQL.
5. **Dual ORM/SQL Setup:** `drizzle-orm` and `drizzle-kit` are present in `package.json`, while runtime queries use `pg.Pool` (`lib/drizzle-client.ts`) and migrations are raw SQL (`supabase/migrations/`).
