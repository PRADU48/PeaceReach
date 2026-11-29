# Infrastructure and Deployment Guide

> **Note:** Live deployment to Vercel, Supabase, and Cloudflare has **NOT BEEN EXECUTED** or verified in this handover environment. The steps below document the repository's deployment configuration for a buyer provisioning their own accounts.

## 1. Required External Services & Cost Categories

| Service | Role | Likely Cost Category |
|---|---|---|
| **Vercel** | Hosts Next.js 15 app + 3 daily cron jobs (`vercel.json`) | Free / Pro tier depending on team/bandwidth/cron frequency |
| **Supabase** | Managed PostgreSQL + Auth (Google OAuth provider for Gmail connect) | Free / Pro tier depending on DB size and compute |
| **Cloudflare Workers** | Runs 1-min dispatch poller (`* * * * *`) + open/click/unsubscribe edge endpoints | Free / Paid Workers plan depending on request volume |
| **Cloudflare Turnstile** | Bot protection on signup | Free tier |
| **Razorpay** | Subscription checkout & webhooks (optional if `PAYMENTS_ENABLED=false`) | Transaction-fee based |
| **Transactional SMTP** | Password resets & compliance verification emails | Buyer-selected SMTP provider |

## 2. Step-by-Step Buyer Deployment Procedure

### Step 1: Provision Supabase PostgreSQL & Auth
1. Create a new Supabase project.
2. Apply all 50 SQL migrations in `supabase/migrations/` in chronological filename order (`20260501_*` through `20260707_*`) using `supabase db push` or `psql "$DATABASE_URL"`.
3. Verify `20260706_enable_rls_all_server_tables.sql` ran so RLS is enabled on all server-managed tables.
4. In Supabase Auth -> Providers -> Google, configure your Google Cloud OAuth Client ID & Secret with callback URL `<APP_URL>/api/auth/oauth/callback` and Gmail send scope (`https://www.googleapis.com/auth/gmail.send`).

### Step 2: Deploy Next.js Application to Vercel
1. Connect the repository to a Vercel project (`framework: nextjs`).
2. Configure all required production environment variables (see `docs/ENVIRONMENT_VARIABLE_REFERENCE.md`), then run `npm run validate:env` locally/CI to verify.
3. Deploy. Vercel automatically registers the 3 cron jobs from `vercel.json`:
   - `0 1 * * *` -> `/api/cron/webhooks`
   - `15 1 * * *` -> `/api/cron/queue-recovery`
   - `30 1 * * *` -> `/api/cron/billing`
4. Verify `/api/health/live` and `/api/health/ready` return `200`.

### Step 3: Deploy Cloudflare Worker
1. `cd cloudflare-worker && npm ci`
2. Set Wrangler secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DISPATCH_WORKER_SECRET`, `INTERNAL_WORKER_SECRET`, `ENCRYPTION_KEY`, `TOKEN_SIGNING_SECRET`.
3. Set `APP_URL` in `cloudflare-worker/wrangler.toml` (or via Wrangler vars) to your production Vercel URL.
4. Run `npm run deploy` (`wrangler deploy`).

### Step 4: Configure Razorpay (if `PAYMENTS_ENABLED=true`)
1. Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` to Vercel.
2. Configure Razorpay webhook URL `<APP_URL>/api/payments/webhook` for subscription/payment/refund events.
