# Executive Technical Overview

**Product:** PaceReach  
**Category:** Cold-Outreach & Email-Deliverability SaaS  
**Transaction Scope:** Exclusive source-code and associated IP/asset transfer (no ongoing support, hosting, or customer data included)  
**Revenue / Active Customers:** ₹0 / None  

---

## 1. What PaceReach Is

PaceReach is a modular-monolith SaaS application built on Next.js 15 (App Router), React 19, TypeScript (strict mode), PostgreSQL (Supabase), and a Cloudflare Worker for scheduled email queue dispatch. It enables users to connect Gmail OAuth 2.0 or custom SMTP inboxes, manage outreach campaigns and follow-up sequences, enforce suppression/unsubscribe rules, track delivery/bounce/open/click events, and subscribe via Razorpay billing.

## 2. Actual Verified Stack vs. Initial Assumptions

| Component | Observed in Repository | Notes |
|---|---|---|
| Web Framework | Next.js 15.3.1 (App Router) + React 19.1.0 | Also includes legacy `pages/` error pages (`_app`, `404`, `500`) |
| Language | TypeScript 5.8.3 (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`) | `cloudflare-worker` uses TypeScript 5.7.0 |
| Styling & UI | Tailwind CSS v4 (`@tailwindcss/postcss`), `radix-ui`, `shadcn`, `chart.js` | Verified in `package.json` |
| Database & ORM | PostgreSQL via `pg` (`^8.20.0`) + `drizzle-orm` (`^0.45.2`) | **Important:** `lib/drizzle-client.ts` implements a Prisma-shaped `dbClient` facade over `pg.Pool`; schema changes are managed via 50 raw SQL migrations in `supabase/migrations/`, not `drizzle-kit` |
| Auth & RBAC | Custom JWT (`pacereach_session_v2`, `jsonwebtoken`/`jose`), `bcryptjs`, `UserRole` RBAC, `sessionVersion` revocation | Supabase Auth is used strictly for Gmail OAuth inbox connection (`mode=connect`), not user login |
| Email Dispatch | `nodemailer` (`^10.0.1`) for custom SMTP; Gmail REST API via OAuth tokens; Cloudflare Worker (`cloudflare-worker/src/index.ts`) calling `/api/dispatch/send` | Worker `/dispatch` endpoint is retired (`410 Gone`) to prevent split-brain dispatch |
| Billing | Razorpay REST API + HMAC-SHA256 webhook verification (`lib/billing/`) | Feature-gated by `PAYMENTS_ENABLED`; live transactions **NOT VERIFIED** |
| Bot Protection | Cloudflare Turnstile (`lib/signup-protection.ts`) + honeypot + form-age check | Controlled by `TURNSTILE_ENABLED` / `DISABLE_TURNSTILE` |
| Hosting & Crons | Vercel (`vercel.json` defines 3 daily crons) + Cloudflare Worker (`* * * * *` cron) | Live deployment **NOT VERIFIED** |

## 3. Commercial & Technical Readiness Summary

- **Codebase Health:** `npm run lint`, `npm run typecheck`, `npm run build` (`NODE_ENV=production`), `cloudflare-worker` `tsc --noEmit`, and all 10 automated test suites (`npm run test:all`) pass locally.
- **Security Posture:** Hardened against common web vulnerabilities (CSRF origin checks, timing-safe secret comparison, AES-256-GCM credential encryption, SSRF IP/DNS blocking for custom SMTP, fail-closed webhook/cron secrets, default-deny RLS on 50+ tables). No live penetration test has been performed (**NOT VERIFIED**).
- **Live Integrations:** Database connectivity, Gmail OAuth, live SMTP delivery, Razorpay checkout/webhooks, Turnstile verification, and Cloudflare/Vercel deployment require buyer-owned credentials and are **NOT VERIFIED** in this environment.
