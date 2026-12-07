# PaceReach — Project Scope & Self-Hosting Boundaries

This document outlines what is included in the **PeaceReach (PaceReach)** open-source repository versus which external cloud accounts, credentials, and infrastructure you must provision when self-hosting.

---

## 1. Open-Source License & Scope

PeaceReach is released under the [MIT License](../LICENSE). Anyone is free to use, modify, self-host, and distribute the codebase in accordance with the license terms.

---

## 2. Included in the Repository

The repository contains 100% of the application source code, database migrations, and operational documentation required to run the platform:

1. **Web Application Source Code**:
   - Next.js 15 App Router codebase with React 19, TypeScript, and Tailwind CSS.
   - All server components, interactive client islands, and telemetry dashboards.
   - All REST API endpoints and server actions.
2. **Autonomous Queue Dispatcher**:
   - Complete Cloudflare Worker source code (`cloudflare-worker/src/index.ts`).
   - Deployment configuration and build manifests (`wrangler.toml`, `package.json`).
3. **Database Architecture**:
   - 48 sequential PostgreSQL migrations in `supabase/migrations/`.
   - Complete schema definitions, foreign key relationships, triggers, indexes, and Row Level Security (RLS) policies.
4. **Automated Verification Suite**:
   - Unit test suites covering billing entitlements, plan quotas, and signatures (`lib/billing/*.test.ts`).
   - Security verification scripts for API guardrails, HMAC token signing, and Content Security Policy nonces (`scripts/*.ts`).
   - Database connection pool tests and transaction rollback verifications.
5. **Configuration Templates & Assets**:
   - Fully documented `.env.example` environment variable template.
   - Public assets, SVGs, favicon assets, and web app manifest.
6. **Documentation**:
   - Comprehensive documentation suite spanning architecture, schema, business logic, API references, deployment procedures, operations runbooks, and customization guides.

---

## 3. External Services & Self-Hoster Responsibilities

Because this is an open-source codebase, no hosted infrastructure, API keys, or production data are bundled. Self-hosters provision their own external accounts and secrets:

| Category | External Requirement | Self-Hosting Action |
| :--- | :--- | :--- |
| **Hosting & Cloud Accounts** | Vercel, Supabase, Cloudflare, and Google Cloud Console accounts. | Deploy the code to your own cloud accounts as documented in `DEPLOYMENT_GUIDE.md` and `SELF-HOSTING.md`. |
| **Merchant Billing Accounts** | Razorpay merchant account (optional, only if enabling paid plans). | Register your own Razorpay (or custom) merchant account and supply API keys, or keep `PAYMENTS_ENABLED="false"`. |
| **Production Credentials** | API keys, OAuth client secrets, database passwords, JWT secrets, and worker tokens. | Generate fresh cryptographic secrets during setup (`npm run rotate:secrets` or `openssl rand -hex 32`). |
| **Production Data** | PostgreSQL database records, user accounts, and analytics. | Start with a clean database bootstrapped via the migrations in `supabase/migrations/`. |
| **Domain Names** | Custom domain name for your deployment. | Configure `APP_URL` in `.env` to point to your own `https://` domain. |

---

## 4. Verification Summary

- **Code Quality**: The codebase passes `npm run typecheck` (0 errors), `npm run lint` (0 errors), and `npm run build`.
- **Security Posture**: Zero production secrets or personal developer credentials are committed in the repository.
- **Independence**: The software operates entirely on standard open-source runtimes (Node.js 20+, PostgreSQL 15+) and standard cloud provider primitives without proprietary vendor lock-in.
