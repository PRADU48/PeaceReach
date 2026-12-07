# Self-Hosting & Operations Setup Guide

**Target Reader**: Self-Hosters, Contributors, Systems Engineers, & DevOps Engineers  
**Platform**: PeaceReach (PaceReach) Open-Source Platform  
**Prerequisites**: Node.js 22 LTS (or 20+ LTS), npm 10+, Git, OpenSSL

---

## 1. Installation

```bash
git clone https://github.com/PRADU48/PeaceReach.git
cd PeaceReach
npm ci
cd cloudflare-worker && npm ci && cd ..
```

---

## 2. Required Environment Variables & White-Labeling

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Generate 32-byte cryptographic hex keys (or run `npm run rotate:secrets`):

```bash
openssl rand -hex 32 # JWT_SECRET
openssl rand -hex 32 # ENCRYPTION_KEY (64 hex chars / 32 bytes)
openssl rand -hex 32 # DISPATCH_WORKER_SECRET
openssl rand -hex 32 # INTERNAL_WORKER_SECRET
openssl rand -hex 32 # CRON_SECRET
openssl rand -hex 32 # DELIVERABILITY_WEBHOOK_SECRET
openssl rand -hex 32 # TOKEN_SIGNING_SECRET
```

### Custom Domain & White-Labeling
All domain references (SEO canonical URLs, OAuth redirect URIs, SMTP `Message-ID` headers, auth cookie cleanup, and Cloudflare Worker callbacks) are driven by `APP_URL`:

```env
APP_URL="https://app.yourdomain.com"
```

No source-code edits are required to rebrand the domain. In production, `APP_URL` is mandatory and must use `https://` (non-localhost).

---

## 3. Database & Supabase Setup

The application uses PostgreSQL (Supabase) with Row Level Security (RLS).

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. In **Project Settings -> Database**, retrieve:
   - **Transaction Pooler Connection String** (Port `6543`) -> `DATABASE_URL` (keep `DB_POOL_MAX="2"` on Vercel serverless).
   - **Direct Connection String** (Port `5432`) -> `DIRECT_URL` (for migrations).
3. In **Project Settings -> API**, copy:
   - `Project URL` -> `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_URL`
   - `anon / public` key -> `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `service_role` key -> `SUPABASE_SERVICE_ROLE_KEY` (server-only, never expose to client).
4. Apply all **50 migrations** in `supabase/migrations/` (including `20260706_enable_rls_all_server_tables.sql` and `20260707_email_events_provider_event_id_unique.sql`):
   ```bash
   npx supabase link --project-ref your-project-ref
   npx supabase db push
   ```
5. Verify database connectivity:
   ```bash
   npm run check:db
   ```

### RLS Security Architecture
- **Client-scoped snake_case tables** (`users`, `workspaces`, `campaigns`, `campaign_steps`, `contacts`, `provider_accounts`, `email_accounts`, `email_jobs`, `email_events`, `unsubscribes`, `suppression_list`, `beta_access`, `workspace_usage_daily`) enforce `auth.uid()` RLS policies.
- **Server-only tables** (`"User"`, `"SmtpAccount"`, `"PasswordResetToken"`, `"Billing*"`, `"Admin*"`, `"Ops*"`, `"EmailJob"`, etc.) have RLS enabled with default-deny for `anon` and `authenticated` PostgREST roles; the Next.js backend accesses them exclusively via `pg` (`DATABASE_URL`) or `SUPABASE_SERVICE_ROLE_KEY`.

---

## 4. Email Provider Configuration (Google OAuth & SMTP)

1. In [Google Cloud Console](https://console.cloud.google.com), enable the **Gmail API**.
2. Configure the OAuth consent screen with scopes:
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/userinfo.email`
   - `openid`
3. Create a Web Application OAuth client ID with Authorized Redirect URI:
   - Local: `http://localhost:3000/api/auth/oauth/callback`
   - Production: `https://app.yourdomain.com/api/auth/oauth/callback`
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
5. Configure transactional SMTP (`TRANSACTIONAL_SMTP_HOST`, `TRANSACTIONAL_SMTP_PORT`, `TRANSACTIONAL_SMTP_USERNAME`, `TRANSACTIONAL_SMTP_PASSWORD`, `TRANSACTIONAL_FROM_EMAIL`).

---

## 5. Razorpay Payment Gateway Setup (Optional)

If you want to enable paid plans on your self-hosted instance:

1. In [dashboard.razorpay.com](https://dashboard.razorpay.com), generate your API keys:
   - `RAZORPAY_KEY_ID` and `NEXT_PUBLIC_RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
2. Configure Webhook URL: `https://app.yourdomain.com/api/payments/webhook` with `RAZORPAY_WEBHOOK_SECRET` and events:
   - `subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `payment.captured`, `payment.failed`
3. Set `PAYMENTS_ENABLED="true"` when ready to accept live payments.

---

## 6. Cloudflare Worker Deployment (Email Dispatcher)

The Cloudflare Worker (`cloudflare-worker/wrangler.toml`) runs every minute (`* * * * *`) to dispatch queued campaign emails.

```bash
cd cloudflare-worker
npm install
npx wrangler login
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put DISPATCH_WORKER_SECRET
npx wrangler secret put INTERNAL_WORKER_SECRET
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put TOKEN_SIGNING_SECRET
npx wrangler secret put APP_URL
npx wrangler deploy
```

Set `DISPATCH_WORKER_URL` in your Next.js `.env` to the deployed `workers.dev` (or custom) URL.

---

## 7. Vercel Deployment & Cron Scheduling

1. Import the repository into Vercel and set all production environment variables (including `CRON_SECRET`, `ADMIN_EMAILS`, and `LEGAL_SUPPORT_EMAIL`).
2. `vercel.json` schedules the 3 internal maintenance endpoints daily (compatible with Vercel Hobby & Pro):
   - `/api/cron/webhooks` (`0 1 * * *`)
   - `/api/cron/queue-recovery` (`15 1 * * *`)
   - `/api/cron/billing` (`30 1 * * *`)
   - *(Note: Mailbox warmup ramp-up is enforced inline during campaign dispatch; `/api/cron/warmup` is retired.)*
3. Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` to these endpoints. On Vercel Pro or an external scheduler (e.g., cron-job.org), you may increase `/api/cron/webhooks` and `/api/cron/queue-recovery` to every 5–15 minutes.

---

## 8. Security Configuration

- **Auth & RBAC**: JWT cookies (`pacereach_session_v2`), `ADMIN`/`SUPER_ADMIN` role enforcement in `middleware.ts`, and `ADMIN_EMAILS` allowlist.
- **Encryption**: SMTP/OAuth credentials encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).
- **Bot Protection**: Configure Cloudflare Turnstile (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_ENABLED="true"`).
- **Webhooks**: Delivery webhook (`/api/webhooks/delivery`) strictly requires `DELIVERABILITY_WEBHOOK_SECRET` and fails closed if missing.
- **CSP**: Per-request cryptographic nonces generated in `middleware.ts`.

---

## 9. Backup & Recovery

- **Database**: Enable Supabase Point-in-Time Recovery (PITR) or scheduled `pg_dump` backups via `DIRECT_URL`.
- **Queue Recovery**: Stuck `PROCESSING` email jobs (>15 minutes) are automatically reclaimed or marked `FAILED` transactionally via `lib/queue-recovery.ts` (invoked by both `/api/cron/queue-recovery` and `/api/internal/worker` using `QueueWorkerLease` + `FOR UPDATE SKIP LOCKED`).

---

## 10. Testing & Verification

Run the full local verification suite (also enforced by `.github/workflows/ci.yml`):

```bash
npm run typecheck
npm run lint
npm run test:billing
npm run test:security
npm run test:error-handling
npm run test:db
npm run test:hardening
npm run build
```

---

## 11. Production Launch Checklist

- [ ] All required `.env` secrets generated (no placeholders).
- [ ] `APP_URL` set to your custom `https://` domain.
- [ ] All 50 Supabase migrations applied (`20260706_enable_rls_all_server_tables.sql` included).
- [ ] Google OAuth redirect URI updated to `https://app.yourdomain.com/api/auth/oauth/callback`.
- [ ] Razorpay live keys & webhook configured (if billing is enabled).
- [ ] Cloudflare Worker deployed with matching secrets and active `* * * * *` cron.
- [ ] Vercel `CRON_SECRET` set and `/api/health/ready` returning `200`.
- [ ] `npm run build` and all `npm run test:*` suites pass with 0 errors.

---

## 12. Known Limitations

- **Vercel Hobby Cron Frequency**: `vercel.json` uses daily schedules so deployments succeed on Vercel Free/Hobby plans; high-volume production deployments should upgrade to Vercel Pro or trigger `/api/cron/webhooks` and `/api/cron/queue-recovery` every 5 minutes via an external cron.
- **E2E Browser Tests**: Automated tests cover billing, security headers/CSP, error core, DB pooling, and hardening regressions; there is no Playwright/Cypress browser E2E suite included.
- **Theme**: The UI is designed around a light warm-neutral + burgundy palette; `.dark` CSS tokens are defined in `app/globals.css`, but no user-facing dark-mode toggle is exposed.
