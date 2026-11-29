# Environment Variable Reference

Derived from `lib/env.ts` (`runtimeEnvSchema`) and `.env.example`.

## 1. Required in Production (`NODE_ENV=production`)

| Variable | Purpose | Notes |
|---|---|---|
| `APP_URL` | Canonical public HTTPS origin | Required in production; used for CSRF origin allowlist & OAuth callbacks |
| `DATABASE_URL` | PostgreSQL connection string | Required in production (`SUPABASE_DB_URL` fallback is rejected in prod) |
| `JWT_SECRET` | Signs/verifies `pacereach_session_v2` cookies | Min 32+ random bytes recommended |
| `ENCRYPTION_KEY` | AES-256-GCM key for `SmtpAccount` credentials | Rotating requires re-encrypting stored credentials |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Required for Gmail OAuth |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase anon/publishable key | Required for Gmail OAuth |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | Used by worker & PostgREST fallback |
| `ADMIN_EMAILS` | Comma-separated admin allowlist | Fails closed if empty in production |
| `LEGAL_SUPPORT_EMAIL` | Contact email on legal/support pages | Required in production |

## 2. Worker, Cron & Webhook Secrets

| Variable | Purpose |
|---|---|
| `CRON_SECRET` | Authenticates Vercel cron routes (`/api/cron/*`, `/api/db/health`, `/api/health/ops-summary`) |
| `DISPATCH_WORKER_SECRET` | Authenticates Cloudflare Worker calls to `POST /api/dispatch/send` |
| `INTERNAL_WORKER_SECRET` | Authenticates internal worker endpoints (`/api/internal/worker`) |
| `DELIVERABILITY_WEBHOOK_SECRET` | Authenticates `/api/webhooks/emails` and `/api/webhooks/delivery` (fails closed if unset) |
| `TOKEN_SIGNING_SECRET` | Cloudflare Worker HMAC signing secret for tracking/unsubscribe tokens |

## 3. Billing (`PAYMENTS_ENABLED`)

| Variable | Purpose |
|---|---|
| `PAYMENTS_ENABLED` | `"true"` or `"false"` (default disabled) |
| `RAZORPAY_KEY_ID` | Required when `PAYMENTS_ENABLED=true` (`rzp_live_...` in prod) |
| `RAZORPAY_KEY_SECRET` | Required when `PAYMENTS_ENABLED=true` |
| `RAZORPAY_WEBHOOK_SECRET` | Required when `PAYMENTS_ENABLED=true` |
| `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` | Optional previous secret for zero-downtime rotation |
| `RAZORPAY_LITE_PLAN_ID` / `RAZORPAY_STARTER_PLAN_ID` | Optional; auto-provisioned into `billing_provider_plans` if omitted |
| `PROMO_CODES_JSON` | Optional JSON promo code config |

## 4. Transactional SMTP, Turnstile & Feature Flags

| Variable | Purpose |
|---|---|
| `TRANSACTIONAL_SMTP_HOST`, `PORT`, `USERNAME`, `PASSWORD`, `FROM_EMAIL`, `SECURE` | System transactional email (password reset, compliance verification) |
| `TURNSTILE_ENABLED`, `DISABLE_TURNSTILE`, `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile bot protection |
| `FREE_BETA_ENABLED`, `FREE_BETA_PUBLIC_MAX_USERS`, `FREE_BETA_FOUNDER_RESERVED_SEATS`, `FREE_BETA_TOTAL_MAX_USERS`, `FREE_BETA_DURATION_DAYS`, `FREE_BETA_DAILY_SEND_CAP`, `FOUNDER_EMAILS` | Free beta seat & quota controls |
| `DB_SSL`, `DB_SSL_CA_CERT`, `DB_POOL_MAX`, `DB_RETRY_ATTEMPTS`, `DB_CIRCUIT_FAILURE_THRESHOLD` | PostgreSQL pool, TLS, retry, and circuit-breaker tuning |
