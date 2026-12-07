# PaceReach

> **High-Trust Cold Outreach & Deliverability SaaS Infrastructure.**  
> Engineered to preserve sender reputation, optimize Google Workspace & custom SMTP inbox placement, and run reliably on serverless + edge infrastructure.

* **Maintainers**: Pradhumn Pawar & PeaceReach Contributors
* **Repository State**: Open Source (MIT) — Production-Ready
* **License**: [MIT License](LICENSE)

---

## 1. System Verification & Status

| Verification Gate | Command | Status | Details |
| :--- | :--- | :--- | :--- |
| **TypeScript Validation** | `npm run typecheck` | ✅ **Passed (0 errors)** | Strict typechecking across the entire Next.js codebase |
| **ESLint Quality Gate** | `npm run lint` | ✅ **Passed (0 errors)** | Conforms to Next.js 15 & React 19 ESLint rules |
| **Production Build** | `npm run build` | ✅ **Passed** | 103 dynamic and static routes compiled (`103 kB` shared First Load JS) |
| **Billing Test Suite** | `npm run test:billing` | ✅ **Passed** | Plan resolution, checkout guards, Razorpay signatures, promo codes |
| **Security Test Suite** | `npm run test:security` | ✅ **Passed (5/5)** | Cron/worker tokens, white-label URLs, CSP nonces, OAuth guardrails |
| **Error Handling Suite** | `npm run test:error-handling` | ✅ **Passed** | Trace IDs, error normalization, database circuit breaker |
| **DB Pool Suite** | `npm run test:db` | ✅ **Passed** | PostgreSQL pool resilience, retry policy, transactions |
| **Hardening Suite** | `npm run test:hardening` | ✅ **Passed** | Regression suite for auth, tenant isolation, and input validation |
| **Production Readiness Suite** | `npm run test:buyer-readiness` | ✅ **Passed (9/9)** | Email webhook deduplication, SMTP dispatch, payment error sanitization |
| **Security Hardening** | `npx tsx --test scripts/test-security-hardening.ts` | ✅ **Passed (8/8)** | SMTP SSRF blocking, TLS verification, tenant isolation, CSRF |
| **Queue & Billing Reliability** | `npx tsx --test scripts/test-queue-billing-reliability.ts` | ✅ **Passed (6/6)** | Per-user lease, 500-row batching, retired `/dispatch` (`410 Gone`) |

---

## 2. Detailed Technology Stack

| Layer | Technology | Version / Spec | Purpose & Implementation |
| :--- | :--- | :--- | :--- |
| **Frontend & SSR** | Next.js (App Router) | `15.3+` (React Compiler enabled) | Full-stack web app, SSR pages, REST API routes, Edge Middleware |
| **UI Runtime** | React / React DOM | `19.1.x` | Interactive client cockpits, forms, and modals |
| **Language** | TypeScript | `5.8.x` (`strict`) | End-to-end type safety across Next.js app and Cloudflare Worker |
| **Styling & UI** | Tailwind CSS v4 + Radix UI + Vanilla CSS | `4.2.x` / `radix-ui 1.4.x` | 10-30-60 warm-neutral + burgundy token system (`app/globals.css`) |
| **Charts & Telemetry** | Chart.js + `react-chartjs-2` | `4.5.x` / `5.3.x` | Deliverability & send-volume analytics |
| **Database & ORM** | PostgreSQL (Supabase) + `pg` + Drizzle ORM | `pg 8.20` / `drizzle-orm 0.45` | Serverless-tuned PgBouncer pool, circuit breaker, 50 SQL migrations + RLS |
| **Auth & Sessions** | `jose` + `jsonwebtoken` + `bcryptjs` | `jose 6.x` / `jwt 9.x` | Stateless HS256 JWT (`pacereach_session_v2`), `sessionVersion` revocation, RBAC |
| **Email Transport** | Gmail REST API (OAuth 2.0) + `nodemailer` | `nodemailer 10.x` | Direct user-authenticated Gmail & SSRF-hardened custom SMTP (`TLS` enforced) |
| **Payments** | Razorpay REST + Webhooks | HMAC-SHA256 | Subscription lifecycle state machine, idempotent webhook queue, promo codes |
| **Edge Dispatcher** | Cloudflare Workers (`wrangler`) | `compatibility_date 2024-12-01` | 1-minute cron (`* * * * *`), batch dispatch (`BATCH_SIZE=5`), open/click tracking |
| **Bot Protection** | Cloudflare Turnstile | Widget + Server Verify | Signup & auth abuse protection |
| **Validation** | Zod | `3.25.x` | Strict runtime schema validation on API boundaries & env config |
| **Observability** | Structured JSON Logger + `instrumentation.ts` | Request/Trace/Correlation IDs | DB-backed `app_error_events`, route metrics, and safe Sentry wrapper |

---

## 3. Logical Architecture & Data Flows

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           PaceReach SaaS                                │
└──────────────┬───────────────────────────┬──────────────────────────────┘
               │                           │
    ┌──────────▼──────────┐     ┌──────────▼──────────┐
    │  Public Interfaces  │     │ Authenticated App   │
    │  - Editorial Hero   │     │ - Cockpit Dashboard │
    │  - Architecture     │     │ - Inboxes (OAuth/SMTP)
    │  - Playbooks Grid   │     │ - Campaign Wizard   │
    │  - Pricing & Plans  │     │ - Deliverability    │
    │  - FAQ & Contact    │     │ - Template Composer │
    │  - Auth (Login/Join)│     │ - Feature Center    │
    │  - Legal Center     │     │ - Admin Console     │
    └─────────────────────┘     └──────────┬──────────┘
                                           │
 ┌─────────────────────────────────────────┼────────────────────────────────────────┐
 │                                         │                                        │
┌▼──────────────────────┐      ┌───────────▼───────────┐      ┌─────────────────────▼┐
│ Email Providers       │      │ PostgreSQL (Supabase) │      │ Cloudflare Worker    │
│ - Gmail OAuth 2.0 API │      │ - Transaction Pooler  │      │ - Cron (* * * * *)   │
│ - Custom SMTP (TLS)   │      │ - RLS + Service Role  │      │ - Calls /api/internal│
│ - Zero Shared IPs     │      │ - SKIP LOCKED Queue   │      │ - Pixel/Click Tokens │
└───────────────────────┘      └───────────────────────┘      └──────────────────────┘
```

### Key Logical Flows

1. **Request & Security Pipeline (`middleware.ts`)**
   - Generates per-request cryptographic CSP nonces (`x-nonce`), trace headers (`x-request-id`, `x-trace-id`, `x-correlation-id`), and security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`).
   - Enforces JWT verification on protected UI and API routes, plus `ADMIN` / `SUPER_ADMIN` role checks on `/admin`, `/api/admin`, `/owner`, and `/api/owner`.
   - Route handlers re-verify `sessionVersion` and DB roles (`lib/auth.ts`, `lib/admin-access.ts`), preventing stale-token reuse after logout or password reset.
2. **Campaign Launch & Queue Dispatch**
   - Campaign launch (`app/api/campaigns/launch`) validates plan entitlements (`lib/entitlement-resolver.ts`), filters against `suppression_list` and `unsubscribes` in batches, and inserts `email_jobs` in 500-row chunks.
   - **Canonical Dispatch Lane:** The Cloudflare Worker (`cloudflare-worker/src/index.ts`) triggers every minute (`* * * * *`) and invokes `/api/internal/worker` (direct worker `/dispatch` is retired with `410 Gone` to prevent split-brain).
   - Jobs are claimed transactionally using `QueueWorkerLease` + `FOR UPDATE SKIP LOCKED` with per-user concurrency leases, warmup ramp limits, and `sendAt` backoff.
   - SMTP passwords and OAuth refresh tokens are encrypted at rest with AES-256-GCM (`lib/crypto.ts`) and decrypted only at dispatch time; custom SMTP targets are validated against private/loopback/metadata IP ranges (`lib/smtp-security.ts`) to block SSRF.
3. **Billing & Entitlement State Machine (`lib/billing/`)**
   - Razorpay checkout creates/resolves provider plans and verifies HMAC-SHA256 signatures on `/api/payments/webhook` (128 KB payload cap + DB-backed rate limit).
   - Webhook events are enqueued idempotently and reconciled into workspace entitlements (`ACTIVE`, `PAST_DUE`, `CANCELLED`, manual overrides) with fail-closed zero quota for unknown/expired plans.
4. **Deliverability & Webhook Deduplication**
   - `/api/webhooks/emails` and `/api/webhooks/delivery` require `DELIVERABILITY_WEBHOOK_SECRET` (fail-closed), deduplicate by `providerEventId`, auto-suppress bounces/complaints, and cancel future follow-up steps for bounced/replied contacts.
   - `/api/unsubscribe` verifies signed tokens and renders HTML-escaped opt-out confirmations.

---

## 4. Hosting & Infrastructure Topology

PaceReach is designed for a **low-ops, serverless-first cloud stack** with zero long-running VMs to manage:

| Component | Hosting Provider | Runtime / Tier Notes | Configuration File |
| :--- | :--- | :--- | :--- |
| **Web App & API** | **Vercel** | Serverless Node.js 22 LTS; `DB_POOL_MAX=2` per lambda | [vercel.json](vercel.json), [next.config.mjs](next.config.mjs) |
| **Scheduled Maintenance** | **Vercel Crons** | Daily schedules (`0 1 * * *` webhooks, `15 1 * * *` queue recovery, `30 1 * * *` billing) — compatible with Hobby & Pro | [vercel.json](vercel.json) |
| **1-Min Email Dispatcher** | **Cloudflare Workers** | Edge cron `* * * * *`, `BATCH_SIZE=5`, `MAX_RUNTIME_MS=45000`, `nodejs_compat` | [cloudflare-worker/wrangler.toml](cloudflare-worker/wrangler.toml) |
| **Database & RLS** | **Supabase (PostgreSQL)** | Transaction Pooler (`6543`) for app traffic; Direct (`5432`) for 50 SQL migrations; TLS `rejectUnauthorized: true` by default | [supabase/migrations/](supabase/migrations/) |
| **Bot & Edge Protection** | **Cloudflare Turnstile** | Client widget + server-side token verification on auth/signup | `lib/signup-protection.ts` |
| **Payment Gateway** | **Razorpay** | Hosted checkout + signed webhook callbacks (`/api/payments/webhook`) | `lib/billing/` |
| **Email OAuth** | **Google Cloud Console** | Gmail API (`gmail.send`, `userinfo.email`, `openid`) | `lib/gmail-oauth.ts` |

### Database & Rate-Limit Resilience
- **Connection Pooling (`lib/db.ts`):** Tuned for serverless (`idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 5000`, `statement_timeout: 8000`) with exponential retry + circuit breaker.
- **Distributed Rate Limiting (`lib/rate-limit.ts`):** PostgreSQL-backed `RateLimitBucket` table with `SELECT ... FOR UPDATE` row locking (with in-memory fallback when DB is unavailable).
- **Queue Recovery (`lib/queue-recovery.ts`):** Reclaims or fails `PROCESSING` jobs stuck >15 minutes via `/api/cron/queue-recovery` and `/api/internal/worker`.
- **Health & Readiness Probes:** `/api/health/live` (liveness), `/api/health/ready` (DB + readiness snapshot, rate-limited), `/api/health/ops-summary` (cron/admin-authenticated backlog & seat metrics).

---

## 5. Visual Architecture & Design System

PaceReach uses an intentional **10-30-60 design system** built in `app/globals.css` with deliberate typography hierarchy:

- **60% Dominant Foundation:** Warm Neutral Canvas (`#FAF9F5`) & Surface (`#FFFFFF`)
- **30% Secondary Structure:** Secondary Surfaces (`#F8F6F0`, `#F5F3ED`), Borders (`#E4E0D7`), Charcoal Typography (`#18181B`, `#4A4A52`)
- **10% Brand Accent:** Royal Burgundy (`#80142B`, hover `#660D1E`, active `#500A17`) reserved for primary CTAs and active indicators
- **Accessibility & Responsiveness:** `:focus-visible` outlines, targeted `prefers-reduced-motion` rules, `@media (pointer: coarse)` touch targets, and responsive breakpoints from `375px` mobile to `2560px` desktop.

---

## 6. SaaS Plans & Licensing Model

Plan definitions live authoritatively in `lib/plans.ts` and `lib/billing/plans.ts`:

| Plan | Monthly Price | Annual Price | Mailboxes | Daily Cap | Active Campaigns | Capabilities |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Lite** | **$9/mo** | $86/yr *(20% off)* | 1 Inbox | 50 emails/day | 1 Campaign | Sequencing, follow-ups, pre-flight checks |
| **Starter** | **$19/mo** | $182/yr *(20% off)* | 2 Inboxes | 250 emails/day | Unlimited | Automated warmup, inbox rotation, A/B testing, API |

### Free Beta Program (`FREE_BETA_ENABLED=true`):
- Allocates 25 public beta seats + 1 founder seat (26 total).
- Grants 180 days (6 months) of free access to the **Lite** tier with a 25 emails/day safe capacity limit.
- Waitlisted users are tracked in `beta_access` when capacity is reached.

---

## 7. Project Directory Map

```
PeaceReach/
├── app/                           # Next.js App Router (Pages & API Routes)
│   ├── globals.css                # Core 10-30-60 design system & component styles
│   ├── layout.tsx                 # Root layout with metadata, JSON-LD, & consent providers
│   ├── page.tsx                   # Public landing page
│   ├── dashboard/page.tsx         # Operational telemetry cockpit
│   ├── inboxes/page.tsx           # Google Workspace OAuth & Custom SMTP management
│   ├── deliverability/page.tsx    # Deliverability metrics, DNS audit & suppressions
│   ├── campaigns/                 # 4-step campaign builder wizard & detail views
│   ├── templates/page.tsx         # Template composer & sequence library
│   ├── feature-center/page.tsx    # Warmup planner, automation, A/B tests & API
│   ├── admin/                     # Admin & compliance console (RBAC protected)
│   ├── pricing/ & payments/       # Plan selection & Razorpay subscription management
│   ├── api/                       # REST API, cron, health, & webhook endpoints
│   └── (legal)/                   # Terms, Privacy, Gmail Limited Use, DPA, Cookies
├── components/                    # Reusable React UI Components
├── lib/                           # Business Logic, Auth, DB Pool, Billing, Security, Queues
├── cloudflare-worker/             # Cloudflare Dispatcher Worker (wrangler.toml + src/index.ts)
├── scripts/                       # DB checks, secret rotation, security & reliability tests
├── supabase/migrations/           # 50 PostgreSQL + RLS migrations
├── docs/                          # Technical architecture, API, & operations documentation
├── SELF-HOSTING.md                # Step-by-step self-hosting & deployment guide
├── CONTRIBUTING.md                # Open-source contribution guidelines
├── SECURITY.md                    # Vulnerability reporting & security policy
├── LICENSE                        # MIT License
├── middleware.ts                  # CSP nonces, trace headers, & edge route protection
└── vercel.json                    # Vercel daily maintenance cron schedules
```

---

## 8. Local Development Quickstart

### Prerequisites
- Node.js 20.x or 22.x LTS
- npm 10.x or higher

### Installation & Run

```bash
# 1. Clone repository
git clone https://github.com/PRADU48/PeaceReach.git
cd PeaceReach

# 2. Install root and Cloudflare Worker dependencies
npm ci
cd cloudflare-worker && npm ci && cd ..

# 3. Configure environment
cp .env.example .env

# 4. Verify types, linting, and tests
npm run validate
npm run test:billing && npm run test:security && npm run test:buyer-readiness

# 5. Start Next.js development server (with Turbopack)
npm run dev
```

---

## 9. Available NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts Next.js development server with Turbopack |
| `npm run build` | Compiles optimized production bundle (`NODE_ENV=production`) |
| `npm run start` | Runs the compiled Next.js production server |
| `npm run typecheck` | Validates TypeScript types across the Next.js project (`tsc --noEmit`) |
| `npm run lint` | Runs ESLint validation across all components and libraries |
| `npm run validate` | Runs both `lint` and `typecheck` in sequence |
| `npm run test:billing` | Runs unit tests for billing providers, plans, and signatures |
| `npm run test:security` | Runs security checks for tokens, guardrails, and CSP headers |
| `npm run test:error-handling` | Validates error sanitization, trace headers, and circuit breakers |
| `npm run test:db` | Validates PostgreSQL pool resilience, retry logic, and transactions |
| `npm run test:hardening` | Runs regression tests for auth, tenant isolation, and hardening |
| `npm run test:buyer-readiness` | Validates webhook deduplication, SMTP dispatch, and static invariants |
| `npm run build:verify` | Executes `validate` and production `next build` |
| `npm run validate:env` | Verifies production environment variables against security policies |
| `npm run check:db` | Tests PostgreSQL connection string connectivity (`SELECT 1`) |
| `npm run rotate:secrets` | Generates secure cryptographic hex keys for `.env` setup |
| `npm run audit:deps` | Checks production dependencies for security vulnerabilities |

---

## 10. Documentation & Community

PeaceReach includes a complete suite of technical documentation for self-hosting, operations, and contributing:

| Category | Document | Scope & Functional Purpose |
| :--- | :--- | :--- |
| **Setup & Quickstart** | [Self-Hosting & Setup Guide](SELF-HOSTING.md) | Rapid onboarding, local installation, and production launch checklist |
| **Contributing** | [Contributing Guide](CONTRIBUTING.md) | Branch/PR workflow, local test suite, and coding standards |
| **Security Policy** | [Security Policy](SECURITY.md) | Vulnerability reporting, hardening controls, and self-hosting checklist |
| **Code of Conduct** | [Code of Conduct](CODE_OF_CONDUCT.md) | Community standards and enforcement |
| **System Architecture** | [Architecture Documentation](docs/ARCHITECTURE.md) | Subsystems topology, edge gateway, worker coordination, and data flows |
| **Database & Schema** | [Database Schema Guide](docs/DATABASE_SCHEMA.md) | Tables, ERD, 50 migrations, triggers, and RLS architecture |
| **Business Logic** | [Business Logic Specification](docs/BUSINESS_LOGIC.md) | Campaign state machine, pacing, warmup, and reply halt |
| **API Reference** | [REST API Reference](docs/API_REFERENCE.md) | Catalog of endpoints, authentication, and request/response schemas |
| **Environment Variables** | [Environment Variables Reference](docs/ENVIRONMENT_VARIABLES.md) | Variable scopes, generation methods, and safe defaults |
| **Production Deployment** | [Production Deployment Guide](docs/DEPLOYMENT_GUIDE.md) | Vercel, Supabase, Cloudflare Worker, Google Cloud, and Razorpay setup |
| **Integrations** | [Third-Party Integrations Guide](docs/THIRD_PARTY_INTEGRATIONS.md) | Google Workspace OAuth, Gmail REST API, Turnstile, and Supabase |
| **Security Architecture** | [Security Architecture & Controls](docs/SECURITY_ARCHITECTURE.md) | Strict CSP nonces, AES-256-GCM encryption, HMAC signing, RLS |
| **Customization** | [Configuration & Customization Guide](docs/CONFIGURATION_GUIDE.md) | White-labeling (`APP_URL`), brand tokens, plan limits, and pricing |
| **Operations Runbook** | [Operations & Maintenance Runbook](docs/OPERATIONS_MAINTENANCE.md) | Daily/weekly tasks, worker diagnostics, stuck job recovery |
| **Troubleshooting** | [Troubleshooting Guide](docs/TROUBLESHOOTING_GUIDE.md) | Diagnostic runbooks for DB pool, OAuth, webhooks, and worker dispatch |
| **Pricing & Plans** | [Pricing & Plan Configuration Guide](docs/PRICING_PLAN_GUIDE.md) | Plan catalog matrix, daily cap policies, and promo code engine |
| **Known Limitations** | [Known Limitations & Assumptions](docs/KNOWN_LIMITATIONS.md) | Google API quotas, serverless connection pooling requirements |
| **Codebase Map** | [Codebase Map & Subsystems Guide](docs/CODEBASE_MAP.md) | Annotated directory tree and entry points |
| **Project Scope & Licensing** | [Project Scope & Governance Notes](docs/HANDOVER_TRANSFER_NOTES.md) | Open-source inclusions, external service requirements, and boundaries |

---

## 11. License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Pradhumn Pawar and PeaceReach Contributors.
