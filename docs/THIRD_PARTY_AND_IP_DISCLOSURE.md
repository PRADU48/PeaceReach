# PaceReach — Third-Party Dependencies & Licensing Overview

> **Notice:** This document records observable dependency and licensing facts for contributors and self-hosters. It is not legal advice.

---

## 1. Third-Party Dependencies & Open-Source Licenses

Direct dependencies in `package.json` and `cloudflare-worker/package.json` were reviewed against installed `node_modules/*/package.json` manifests (see also `docs/THIRD_PARTY_DEPENDENCY_AND_LICENSE_AUDIT.md`):

- **Runtime Frameworks & UI:** `next` (`^15.3.1` / `15.5.25`), `react` (`^19.1.0`), `react-dom` (`^19.1.0`), `radix-ui` (`^1.4.3`), `class-variance-authority` (`^0.7.1`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.5.0`), `chart.js` (`^4.5.1`), `react-chartjs-2` (`^5.3.1`), `tw-animate-css` (`^1.4.0`).
- **Database, Auth, Mail & Validation:** `@supabase/ssr` (`^0.10.2`), `@supabase/supabase-js` (`^2.105.3`), `pg` (`^8.20.0`), `drizzle-orm` (`^0.45.2`), `jose` (`^6.2.3`), `jsonwebtoken` (`^9.0.2`), `bcryptjs` (`^2.4.3`), `nodemailer` (`^10.0.1`), `zod` (`^3.25.6`).
- **License Posture:** Direct dependencies use permissive licenses (**MIT**, **MIT-0**, **Apache-2.0**, or **MIT OR Apache-2.0**). No GPL/AGPL/LGPL copyleft licenses were detected among direct dependencies.
- **Vulnerability Audit Status:** `npm run audit:deps` (`npm audit --omit=dev --audit-level=high`) requires network access to `registry.npmjs.org`; run `npm run audit:deps` in a networked environment before deploying to production.

---

## 2. Third-Party Services & External Integrations

The following external platforms are integrated in code and require your own accounts and API keys when self-hosting:
- **Vercel:** Web hosting and daily maintenance crons (`vercel.json`).
- **Supabase (PostgreSQL):** Database, transaction pooler, and RLS (`supabase/migrations/`).
- **Cloudflare Workers & Turnstile:** Edge cron dispatcher (`cloudflare-worker/`) and signup bot protection.
- **Google Cloud Console:** Gmail OAuth 2.0 client credentials (`lib/gmail-oauth.ts`).
- **Razorpay:** Payment gateway, subscription plans, and webhook secrets (`lib/billing/`).

---

## 3. Git History & Contributor Identity Disclosure

Observable commits on `main`:
1. `4c60703` (`2026-10-31`) — `Pradhumn Pawar <pradhumnpawar845@gmail.com>` — `"Initial commit: PaceReach clean production software package"`
2. `231b5c2` (`2026-11-26`) — `PRADU48 <developerpradhumn48@gmail.com>` — `"update"`
3. `0130045` (`2026-11-27`) — `PRADU48 <developerpradhumn48@gmail.com>` — `"fixed some issue before handover"`

Subsequent pre-sale hardening edits were made on `2026-11-29`.

---

## 4. Development Notes

- PeaceReach is licensed under the [MIT License](../LICENSE).
- Portions of the codebase, tests, and technical documentation were developed or refined with AI coding assistants.
- External brand assets, hosted domains, and third-party service accounts are not part of the open-source distribution; configure your own `APP_URL` and provider credentials when self-hosting.
