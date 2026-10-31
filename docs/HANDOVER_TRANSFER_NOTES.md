# PaceReach - Software Handover & Asset Transfer Notes

This document formalizes the commercial and technical boundaries of the PaceReach software asset transfer, enumerating what is included in the code-only delivery package versus what is retained by the seller.

---

## 1. Executive Transfer Summary

The asset being transferred is a **complete, self-contained, commercially transferable software source code package**. The acquiring party receives full ownership of the intellectual property, architecture, database schemas, and documentation required to deploy, operate, customize, and commercially monetize the platform on their own infrastructure.

---

## 2. Inclusions (Transferred Assets)

The `sale-product` package contains 100% of the software assets necessary to run the platform:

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
6. **Technical Handover Documentation**:
   - Exhaustive documentation suite spanning architecture, schema, business logic, API references, deployment procedures, operations runbooks, and customization guides.

---

## 3. Exclusions (Seller-Retained Infrastructure & Accounts)

The source-code transfer specifically **excludes** seller-owned production infrastructure, credentials, accounts, and historical business data:

| Category | Excluded Item | Rationale & Buyer Action |
| :--- | :--- | :--- |
| **Hosting & Cloud Accounts** | Seller Vercel, Supabase, Cloudflare, and Google Cloud Console accounts. | Buyer deploys the code to their own cloud accounts as documented in `DEPLOYMENT_GUIDE.md`. |
| **Merchant Billing Accounts**| Seller Razorpay merchant account and banking linkages. | Buyer registers their own Razorpay (or Stripe) merchant account and supplies their API keys. |
| **Production Credentials** | Seller API keys, OAuth client secrets, database passwords, JWT secrets, and worker tokens. | Buyer generates fresh cryptographic secrets during deployment (`openssl rand -hex 32`). |
| **Production Data** | Seller production database records, customer data, prospect email lists, and analytics records. | Buyer begins with a clean, unpopulated database bootstrapped via the provided migrations. |
| **Domain Names** | Seller proprietary domain names (e.g. `pacereach.com`). | Buyer provisions and attaches their own custom domain name to their deployment. |
| **Operator Tooling** | Internal seller diagnostic scripts that query and decrypt production credentials (e.g. `scripts/debug-jobs.ts`). | Excluded to ensure zero credential leakage and clean code boundaries. |

---

## 4. Technical Due Diligence Sign-Off

- **Code Quality**: The codebase passes `npm run typecheck` (0 errors), `npm run lint` (0 errors), and `npm run build` (all 105 static and dynamic routes compiled successfully).
- **Security Posture**: Zero production secrets or personal developer credentials exist within the transfer package.
- **Independence**: The software operates entirely on standard open-source runtimes (Node.js 20+, PostgreSQL 15+) and standard cloud provider primitives without proprietary vendor lock-in.
