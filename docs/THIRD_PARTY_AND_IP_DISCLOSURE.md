# PaceReach — Third-Party Dependencies & Intellectual Property Disclosure

> **Notice:** This document records observable repository facts for buyer due diligence. It is not legal advice and does not constitute a formal legal IP opinion or clean-room certification.

---

## 1. Third-Party Dependencies & Open-Source Licenses

Direct dependencies in `package.json` and `cloudflare-worker/package.json` were reviewed against installed `node_modules/*/package.json` manifests (see also `docs/THIRD_PARTY_DEPENDENCY_AND_LICENSE_AUDIT.md`):

- **Runtime Frameworks & UI:** `next` (`^15.3.1` / `15.5.25`), `react` (`^19.1.0`), `react-dom` (`^19.1.0`), `radix-ui` (`^1.4.3`), `class-variance-authority` (`^0.7.1`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.5.0`), `chart.js` (`^4.5.1`), `react-chartjs-2` (`^5.3.1`), `tw-animate-css` (`^1.4.0`).
- **Database, Auth, Mail & Validation:** `@supabase/ssr` (`^0.10.2`), `@supabase/supabase-js` (`^2.105.3`), `pg` (`^8.20.0`), `drizzle-orm` (`^0.45.2`), `jose` (`^6.2.3`), `jsonwebtoken` (`^9.0.2`), `bcryptjs` (`^2.4.3`), `nodemailer` (`^10.0.1`), `zod` (`^3.25.6`).
- **License Posture:** Direct dependencies use permissive licenses (**MIT**, **MIT-0**, **Apache-2.0**, or **MIT OR Apache-2.0**). No GPL/AGPL/LGPL copyleft licenses were detected among direct dependencies.
- **Vulnerability Audit Status:** `npm run audit:deps` (`npm audit --omit=dev --audit-level=high`) is **NOT VERIFIED** because the offline environment cannot reach `registry.npmjs.org`. Buyer must run `npm run audit:deps` in a networked environment.

---

## 2. Third-Party Services & External Integrations

The following external platforms are integrated in code and **are not included** in the source-code transfer (buyer must provision their own accounts and API keys):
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

## 4. AI-Assisted Development Disclosure

- Portions of the codebase, tests, and technical documentation were developed or modified with **AI coding assistants**.
- Pre-October 31, 2026 commit history and prompt logs are not preserved due to the squashed initial commit (`4c60703`).

---

## 5. IP Ownership Gaps Requiring Legal Verification

1. **Squashed Initial History:** Granular per-file authorship prior to `2026-10-31` is not verifiable from `.git`.
2. **Multiple Git Author Identities:** Two author names/emails appear in `.git` (`Pradhumn Pawar` and `PRADU48`). Seller should warrant in the Asset Purchase Agreement (APA) that both belong exclusively to the seller.
3. **AI-Generated Code Copyrightability:** Under applicable copyright law, purely AI-generated code without sufficient human creative authorship may have uncertain exclusivity; buyer and seller should address this via explicit seller representations and warranties in the APA.
4. **No Automated OSS License/Snippet Scan or Trademark Clearance:** No FOSSA/Black Duck/ScanCode scan or trademark search for the **"PaceReach"** name/brand has been performed.
5. **External Brand & Domain Assets:** Domains, Google OAuth verification status, Razorpay merchant accounts, and social handles are excluded unless explicitly listed in the sale contract.
