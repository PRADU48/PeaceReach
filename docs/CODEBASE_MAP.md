# PaceReach - Codebase Map & Subsystems Guide

This document provides an annotated structural map of the PaceReach codebase, explaining directory organization, module responsibilities, and key architectural entry points.

---

## 1. Top-Level Directory Layout

```
sale-product/
├── app/                  # Next.js 15 App Router: UI pages and REST API routes
├── cloudflare-worker/    # Autonomous queue dispatch worker (edge cron)
├── components/           # Reusable React 19 UI components and client islands
├── docs/                 # Complete technical documentation suite (14 categories)
├── lib/                  # Core domain services, database layer, cryptography, billing
├── public/               # Static assets, branding graphics, security.txt
├── scripts/              # Automated unit tests, security verifications, DB checks
├── supabase/             # 48 sequential PostgreSQL migration files
├── middleware.ts         # Edge request interceptor: CSP nonces, headers, auth guards
├── next.config.mjs       # Next.js production build and security configuration
├── package.json          # Dependency manifest and lifecycle scripts
└── tsconfig.json         # Strict TypeScript compiler configuration
```

---

## 2. Directory Deep Dives

### 2.1 `app/` (Next.js App Router)
- **Public & Marketing Pages**:
  - `page.tsx`: Premium editorial landing page with live interactive demo previews.
  - `pricing/page.tsx`: Pricing and subscription comparison cards.
  - `terms/`, `privacy/`, `billing-policy/`, `anti-spam/`, `dpa/`: Legal compliance pages.
- **Authenticated Application Pages**:
  - `dashboard/page.tsx`: Main telemetry overview, active campaigns, sending volume.
  - `campaigns/`: Sequence creator, contact uploader, step editor, campaign analytics.
  - `inboxes/`: Google Workspace OAuth mailbox connection, warmup controls.
  - `deliverability/`: Live SPF/DKIM/DMARC DNS checks, spam keyword scanner.
- **`app/api/` (REST Endpoints)**:
  - `api/auth/*`: Signup, login, logout, password resets, Google OAuth callback.
  - `api/campaigns/*`: Campaign CRUD, contact ingestion, launch triggers.
  - `api/dispatch/send`: Queue lease and email send handler (called by Cloudflare Worker).
  - `api/webhooks/*`: Email tracking events, delivery notifications, Razorpay webhooks.
  - `api/health/*`: Live, ready, and ops summary health probes.

### 2.2 `lib/` (Core Business & Infrastructure Layer)
- **`auth.ts`**: JWT session management, bcrypt password verification, cookie serialization.
- **`crypto.ts`**: Symmetric AES-256-GCM encryption/decryption for credentials at rest.
- **`db.ts` & `drizzle-client.ts`**: PostgreSQL connection pooler, retry policy, circuit breaker, Drizzle schema.
- **`campaign-service.ts`**: Sequence state transitions, contact scheduling, pacing algorithms.
- **`google-auth.ts` & `gmail-client.ts`**: Google OAuth 2.0 token refresh and Gmail REST API MIME builder.
- **`warmup-service.ts`**: 4-stage automated mailbox deliverability warmup scheduler.
- **`follow-up-engine.ts` & `drip-campaign.ts`**: Multi-touch follow-up scheduling and atomic reply-halt logic.
- **`billing/`**: Razorpay client, plan policies, subscription state machines, signature verification.
- **`error-core.ts`**: Centralized, sanitized error normalization and structured JSON logging.

### 2.3 `cloudflare-worker/` (Edge Dispatcher Subsystem)
- `src/index.ts`: Worker entry point handling scheduled cron triggers (`* * * * *`), dispatch requests to the Next.js backend, and cryptographic tracking link verification (`/track/*`).
- `wrangler.toml`: Cloudflare Worker environment, cron definitions, and variable bindings.

### 2.4 `scripts/` (Automated Verification & Quality Tools)
- `verify-guardrails.ts`: Validates API route protection and secret header enforcement.
- `verify-worker-token-security.ts`: Validates HMAC token signing and tamper resistance.
- `verify-csp-security.ts`: Validates strict CSP nonces across layout, middleware, and components.
- `test-error-core.ts`: Unit tests for error normalization and circuit breaking.
- `test-db-pool.ts`: Unit tests for database connection pool resilience and transaction rollback.
- `check-db-connection.ts`: Diagnostic database connection probe.
- `validate-env.ts`: Verifies runtime environment variable completeness against production rules.
- `rotate-local-secrets.ts`: Generates fresh cryptographic hex keys for deployment.

### 2.5 `supabase/migrations/` (Database Migrations)
Contains 48 sequential, deterministic SQL files defining all tables, indexes, triggers, and Row Level Security policies from initial schema through the latest features.
