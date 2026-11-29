# Security Audit Report

**Scope:** Static repository review and automated security test execution on the PaceReach codebase.  
**Important:** This is **NOT** a live penetration test or production security certification. Live runtime behavior against external services is **NOT VERIFIED**.

---

## 1. Findings & Remediations

| ID | Severity | Area | Finding / Evidence | Remediation | Status |
|---|---|---|---|---|---|
| SEC-01 | Medium | Info Disclosure | `GET /api/health/ready` returned full `readiness` and `snapshot` (including `runtime` error details and queue metrics) without authentication | Restricted detailed `readiness`/`snapshot` payload to requests with valid `CRON_SECRET` Bearer auth; unauthenticated callers receive only `{ status, checkedAt, checks: { database, queue, billing } }` | **FIXED** |
| SEC-02 | Low | CSRF | `POST /api/campaigns/check` lacked `enforceCsrfProtection(request)` unlike all other authenticated mutating routes | Added `enforceCsrfProtection(request)` and unit test in `scripts/test-buyer-readiness-fixes.ts` | **FIXED** |
| SEC-03 | High | Auth / Session | Legacy session cookies (`pacereach_token`, `pacereach_session`) and missing `sessionVersion` checks could allow stale sessions | `lib/auth.ts` and `middleware.ts` enforce `pacereach_session_v2` and `sessionVersion` validation; legacy cookies are rejected and cleared | **VERIFIED IN CODE** |
| SEC-04 | High | SSRF (Custom SMTP) | User-supplied SMTP host/port could target internal/metadata IPs | `lib/smtp-security.ts` restricts ports (`25,465,587,2525`), blocks private/loopback/metadata IPv4 & IPv6 CIDRs, validates DNS resolution, and disables `rejectUnauthorized: false` | **VERIFIED IN CODE** |
| SEC-05 | High | Tenant Isolation / IDOR | Cross-tenant `SmtpAccount` overwrite risk via explicit ID | `upsertSmtpAccount` scopes updates with `WHERE id = $1 AND "userId" = $2`; tested in `scripts/test-security-hardening.ts` | **VERIFIED IN CODE** |
| SEC-06 | High | Webhook Auth | Unauthenticated or replayed Razorpay/deliverability webhooks | Razorpay uses raw-body HMAC-SHA256 + `timingSafeEqual` + `BillingWebhookEvent` idempotency; deliverability webhooks fail closed without `DELIVERABILITY_WEBHOOK_SECRET` | **VERIFIED IN CODE** |
| SEC-07 | High | Supabase RLS | Unprotected `public` schema tables exposed via PostgREST `anon` key | `20260706_enable_rls_all_server_tables.sql` enables default-deny RLS on 50+ server-managed tables | **STATICALLY CHECKED** |
| SEC-08 | Medium | Dependency Audit | `npm audit --omit=dev` requires network access to npm registry | Offline environment prevented live advisory fetch | **NOT VERIFIED** |

## 2. Residual Risks

- **Turnstile Bypass Flag:** `DISABLE_TURNSTILE=true` is supported in `lib/env.ts` / `lib/signup-protection.ts`; buyer must ensure `DISABLE_TURNSTILE` is unset/`false` in production.
- **In-Memory Rate Limit Fallback:** If PostgreSQL is unavailable, `lib/rate-limit.ts` falls back to per-instance memory buckets, which do not share state across serverless instances.
- **Live Penetration Testing:** Not performed (**NOT VERIFIED**).
