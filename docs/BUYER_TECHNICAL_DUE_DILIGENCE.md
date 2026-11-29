# Buyer Technical Due Diligence

## 1. Executive Summary for Technical Buyers

- **Product State:** Functional, buildable, type-safe Next.js 15 + PostgreSQL + Cloudflare Worker SaaS codebase with **₹0 revenue and 0 customers**.
- **Codebase Quality:** Passes ESLint, TypeScript strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Next.js production build, Cloudflare Worker typecheck, and 10 automated test suites (`npm run test:all`).
- **Operational Verification:** Live database, live email sending, live Razorpay billing, and live cloud deployments are **NOT VERIFIED** in this offline handover package.

## 2. Architecture Strengths

- **Pragmatic Modular Monolith:** Single Next.js codebase + 1 Cloudflare Worker (`cloudflare-worker/src/index.ts`). No over-engineered microservice or broker sprawl.
- **Strong Queue & Billing Primitives:** PostgreSQL `FOR UPDATE SKIP LOCKED` job claiming, `QueueWorkerLease` mutual exclusion, stuck-job recovery, Razorpay HMAC-SHA256 webhook verification with `BillingWebhookEvent` idempotency, and fail-closed entitlement resolution.
- **Security Controls:** CSRF origin validation, `sessionVersion` JWT revocation, AES-256-GCM credential encryption, SMTP SSRF IP/DNS blocking, and default-deny Supabase RLS on 50+ tables.

## 3. Key Technical Risks for Buyer to Account For

1. **ORM Facade vs. Drizzle Expectation:** `lib/drizzle-client.ts` is a custom Prisma-shaped facade over `pg.Pool`, while `supabase/migrations/` holds raw SQL migrations. `drizzle-kit` is not configured.
2. **External Provider Setup:** Google OAuth for `gmail.send` requires Google Cloud app verification for public production users beyond test users.
3. **Offline Dependency Audit:** Buyer must run `npm audit --omit=dev` with internet access before production launch.
4. **Zero Post-Sale Support:** Buyer's engineering team must own deployment, credential setup, and ongoing maintenance.
