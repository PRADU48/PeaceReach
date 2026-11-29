# Test and Verification Matrix

All checks below were executed on **2026-11-29** in the local repository workspace without external network, database, or third-party provider credentials.

| Check | Status | Command / Evidence | Limitation |
|---|---|---|---|
| ESLint (`lint`) | **PASSED** | `npm run lint` (`eslint .`) — exit 0 | Static rules only |
| TypeScript (`typecheck`) | **PASSED** | `npm run typecheck` (`tsc --noEmit`) — exit 0 | Excludes `cloudflare-worker` (checked separately) |
| Worker TypeScript | **PASSED** | `npm run test:worker` (`npm --prefix cloudflare-worker run typecheck`) — exit 0 | Type check only; not deployed to Wrangler |
| Production Build | **PASSED** | `npm run build` (`NODE_ENV=production next build`) — exit 0 (103 routes) | Built without prod env vars; runtime behavior **NOT VERIFIED** |
| Billing Unit Tests | **PASSED** | `npm run test:billing` — all tests pass | Uses mocked Razorpay & DB clients |
| Security Guardrails | **PASSED** | `npm run test:security` — all checks pass | Static & unit-level checks |
| Error Core Tests | **PASSED** | `npm run test:error-handling` — pass | Unit/mocked |
| DB Pool Tests | **PASSED** | `npm run test:db` — pass | Tests pool config/retry behavior without live Postgres |
| Hardening Tests | **PASSED** | `npm run test:hardening` — 5/5 pass | Unit/mocked |
| Buyer Readiness Tests | **PASSED** | `npm run test:buyer-readiness` — 11/11 pass | Includes `/api/health/ready` & `/api/campaigns/check` CSRF tests |
| Phase 1 Fixes Tests | **PASSED** | `npm run test:phase1` — pass | Static & unit checks |
| Queue & Billing Reliability | **PASSED** | `npm run test:queue-billing` — pass | Static & mocked checks |
| Security Hardening Tests | **PASSED** | `npm run test:security-hardening` — 8/8 pass | Mocked DB / unit tests |
| `npm audit --omit=dev` | **NOT VERIFIED** | Offline sandbox has no npm registry access | Buyer must run `npm audit` with network access |
| Live PostgreSQL / Supabase | **NOT VERIFIED** | No `DATABASE_URL` or live Supabase project | Requires buyer Supabase instance |
| Live Gmail OAuth / SMTP | **NOT VERIFIED** | No Google OAuth or SMTP server credentials | Requires buyer credentials & DNS (SPF/DKIM/DMARC) |
| Live Razorpay Checkout/Webhooks | **NOT VERIFIED** | No live Razorpay keys | Requires buyer Razorpay account |
| Production Deployment | **NOT VERIFIED** | Not deployed to Vercel or Cloudflare | Requires buyer hosting accounts |
