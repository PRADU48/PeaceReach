# PaceReach — Technical Audit & Verification Report

> **Audit Scope:** Local static analysis, security review, automated test execution, and production build verification of the **PeaceReach (PaceReach)** open-source repository.  
> **Environment Note:** External cloud services (Supabase, Razorpay, Google OAuth, Cloudflare) are not provisioned in local/CI test runs and must be configured per [SELF-HOSTING.md](../SELF-HOSTING.md).

---

## 1. Key Hardening & Reliability Fixes

1. **Custom SMTP Campaign Launch Unblocked (`P0`):**
   - **Root Cause:** `launchCampaignQueue` in `lib/campaign-queue.ts` previously filtered `smtpAccounts` only for `host === "gmail" || host === "gmail-api"`, blocking valid custom SMTP accounts from launching campaigns. Additionally, `processSingleJob` only mapped `smtp.host === "gmail"` (not `"gmail-api"`) to the Gmail provider.
   - **Fix:** Added `lib/smtp-eligibility.ts` (`resolveEmailProvider`, `validateSendingAccountEligibility`, `filterEligibleSendingAccounts`) to validate Gmail OAuth (`gmail`, `gmail-api`), valid custom SMTP accounts (enforcing `ALLOWED_SMTP_PORTS`, non-empty `host`/`username`/`fromEmail`, and decryptable non-empty credentials), and reject unsupported/disconnected accounts (`resend`, `pacereach-resend`, disconnected Gmail). Updated `pickEligibleSmtpAccountForJob`, `launchCampaignQueue`, and `processSingleJob` in `lib/campaign-queue.ts`.
2. **Duplicate Active-Campaign Limit Consolidated (`P1`):**
   - **Root Cause:** `app/api/campaigns/launch/route.ts` and `lib/campaign-queue.ts` each ran separate raw SQL queries to enforce `activeCampaignLimit`.
   - **Fix:** Exported `assertActiveCampaignLimit` from `lib/campaign-queue.ts` using `planLimits.activeCampaignLimit` and delegated `app/api/campaigns/launch/route.ts` to it while preserving HTTP `400` error mapping.
3. **SMTP Form Reliability & Race-Condition Protection (`P2`):**
   - **Root Cause:** `components/smtp-form.tsx` lacked a double-click guard on `onTestEmail`, used a global `testing` boolean instead of per-account `testingId`, and left stale `testResult` banners visible after editing, saving, deleting, or switching providers.
   - **Fix:** Replaced `testing` with `testingId`, added `actionSeqRef` to ignore stale out-of-order responses, guarded `onTestEmail`/`onSubmit`/`onDelete` against concurrent execution, and cleared `testResult` on provider switch, form reset, edit, save, and delete.
4. **Queue & Worker Config Alignment (`P2`):**
   - **Root Cause:** `cloudflare-worker/wrangler.toml` declared `BATCH_SIZE = "5"` and `MAX_RUNTIME_MS = "45000"`, which conflicted with the canonical `/api/internal/worker` endpoint (`maxDuration = 10`, `9000ms` timeout, `processDueQueue(2)`).
   - **Fix:** Updated `cloudflare-worker/wrangler.toml` to `BATCH_SIZE = "2"` and `MAX_RUNTIME_MS = "9000"` with an explanatory comment.

---

## 2. Security Review Findings

- **Secrets & Environment Handling:** No `.env` or `.env.local` files are present in the repository; only `.env.example` is tracked. No hardcoded live API keys (`sk_live_`, `rzp_live_`, `AIzaSy`, `AKIA`) or private keys were found in source files. Production env validation fails closed (`lib/env.ts`, `lib/crypto.ts`, `middleware.ts`).
- **Authentication & Authorization:** `middleware.ts` enforces HS256 JWT verification and `ADMIN`/`SUPER_ADMIN` checks on `/admin`, `/api/admin`, `/owner`, and `/api/owner`; route handlers re-verify `sessionVersion` and DB roles.
- **Cryptography:** SMTP passwords and OAuth refresh tokens use AES-256-GCM (`lib/crypto.ts`).
- **SSRF & TLS:** `lib/smtp-security.ts` blocks private/loopback/link-local/metadata IP ranges and pins DNS resolution; `lib/mailer.ts` enforces `rejectUnauthorized: true`.
- **CSRF & XSS:** State-changing routes enforce `enforceCsrfProtection` (`Origin` check). Only JSON-LD `<script type="application/ld+json">` tags use `dangerouslySetInnerHTML` with `JSON.stringify(...)`.
- **Logging:** No `console.log`/`error`/`warn` statements logging raw passwords, tokens, or secrets were found.

---

## 3. Locally Verified vs. Externally Unverified Matrix

### Verified Locally (Exit Code 0)
| Check | Command | Result | Scope / Notes |
| :--- | :--- | :--- | :--- |
| **Lint & Typecheck** | `npm run validate` | **PASSED** | `eslint .` + `tsc --noEmit` (0 errors) |
| **Billing Suite** | `npm run test:billing` | **PASSED** | Plan resolution, checkout guards, Razorpay signatures, promo codes (mocked) |
| **Security Suite** | `npm run test:security` | **PASSED** | Cron/worker tokens, CSP nonces, OAuth guardrails |
| **Error Handling** | `npm run test:error-handling` | **PASSED** | Trace IDs, error normalization, circuit breaker |
| **DB Pool Suite** | `npm run test:db` | **PASSED** | Pool retry policy and circuit breaker behavior |
| **Hardening Suite** | `npm run test:hardening` | **PASSED** | Auth, tenant isolation, input validation |
| **Production Readiness** | `npm run test:buyer-readiness` | **PASSED** | Webhook deduplication, SMTP dispatch, error sanitization |
| **Queue & Billing** | `npm run test:queue-billing` | **PASSED** | Per-user lease, 500-row batching, SMTP eligibility (Gmail/SMTP/unsupported), worker alignment, SMTP form guards |
| **Security Hardening** | `npm run test:security-hardening` | **PASSED** | SSRF blocking, TLS verification, tenant IDOR, CSRF |
| **Worker Typecheck** | `npm run test:worker` | **PASSED** | `cloudflare-worker` `tsc --noEmit` |
| **Production Build** | `npm run build` | **PASSED** | `NODE_ENV=production next build` (103 App Router + 3 Pages Router routes) |

### Externally Unverified (Requires Self-Hosted Environment)
| Check / Integration | Status | Reason / Self-Hoster Action |
| :--- | :--- | :--- |
| **`npm run audit:deps`** | **NOT VERIFIED** | Offline sandbox (`ENOTFOUND registry.npmjs.org`). Run `npm audit --omit=dev --audit-level=high` online. |
| **Supabase Migrations (50 files)** | **NOT VERIFIED** | Requires live PostgreSQL/Supabase instance (`supabase/migrations/*`). |
| **Razorpay Checkout & Webhooks** | **NOT VERIFIED** | Requires live/test Razorpay credentials and webhook delivery. |
| **Google OAuth & SMTP Sending** | **NOT VERIFIED** | Requires Google Cloud OAuth app credentials and live SMTP relay. |
| **Cloudflare Worker & Turnstile** | **NOT VERIFIED** | Requires Cloudflare account deployment (`wrangler deploy`) and Turnstile keys. |

---

## 4. Known Technical Debt & Remaining Risks

1. **Dirty Working Tree (Pre-Commit):** Hardening edits and documentation updates are uncommitted in the source repository (no automatic git commit/push was performed prior to packaging).
2. **Vercel Free 10s Execution Ceiling:** `/api/internal/worker` processes up to 2 emails per minute (`120/hour`). Scaling beyond this requires a dedicated worker or higher serverless timeout.
3. **Partial Drizzle Adoption & Legacy `pages/`:** `drizzle-orm`/`drizzle-kit` coexist with raw SQL migrations and `pg.Pool`; `pages/_app.tsx`, `pages/404.tsx`, `pages/500.tsx`, and `pages/_error.tsx` coexist with the App Router.
4. **E2E Browser UI Tests:** No headless Playwright/Cypress suite is present; UI flows are verified via TypeScript, ESLint, production build, and static/unit assertions.
