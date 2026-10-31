# PaceReach - Production Deployment Guide

This guide details the complete, end-to-end production deployment process for PaceReach across your infrastructure, covering Next.js application hosting, Supabase PostgreSQL, Google Cloud Console, Razorpay, and Cloudflare Workers.

---

## 1. Deployment Architecture Summary

A production PaceReach cluster consists of 3 cloud components:
1. **Next.js Web Application**: Hosted on [Vercel](https://vercel.com), AWS ECS, or any Node.js 20+ runtime.
2. **PostgreSQL Database**: Hosted on [Supabase](https://supabase.com) (or self-hosted PostgreSQL 15+).
3. **Queue Dispatcher Edge Worker**: Hosted on [Cloudflare Workers](https://workers.cloudflare.com).

---

## 2. Step 1: Database Provisioning (Supabase)

1. Create a project at [supabase.com](https://supabase.com).
2. Under **Project Settings -> Database**:
   - Copy the **Transaction Pooler** string (Port 6543) -> save as `DATABASE_URL`.
   - Copy the **Direct** connection string (Port 5432) -> save as `DIRECT_URL`.
3. Under **Project Settings -> API**:
   - Copy `Project URL` -> save as `NEXT_PUBLIC_SUPABASE_URL`.
   - Copy `anon / public key` -> save as `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - Copy `service_role key` -> save as `SUPABASE_SERVICE_ROLE_KEY`.
4. Apply all 48 database migrations:
   ```bash
   npx supabase link --project-ref your-project-ref
   npx supabase db push
   ```
5. Verify schema readiness:
   ```bash
   npm run check:db
   ```

---

## 3. Step 2: Google Cloud Console Configuration

1. Visit the [Google Cloud Console](https://console.cloud.google.com).
2. Create a new project (e.g. `your-company-outreach`).
3. Enable the **Gmail API** under **APIs & Services -> Library**.
4. Configure the **OAuth consent screen**:
   - App name, User support email, and Developer contact.
   - Add scopes:
     - `https://www.googleapis.com/auth/gmail.send`
     - `https://www.googleapis.com/auth/gmail.readonly`
     - `https://www.googleapis.com/auth/gmail.modify`
5. Create **Credentials -> OAuth client ID**:
   - Application type: **Web application**.
   - Authorized redirect URIs:
     - Development: `http://localhost:3000/api/auth/gmail/callback`
     - Production: `https://your-domain.com/api/auth/gmail/callback`
6. Save the resulting Client ID and Secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

---

## 4. Step 3: Cloudflare Worker Deployment

1. Navigate to the worker directory:
   ```bash
   cd cloudflare-worker
   npm install
   ```
2. Authenticate Wrangler CLI:
   ```bash
   npx wrangler login
   ```
3. Set production secrets in Cloudflare:
   ```bash
   npx wrangler secret put DISPATCH_WORKER_SECRET
   npx wrangler secret put TOKEN_SIGNING_SECRET
   ```
   *(Ensure `DISPATCH_WORKER_SECRET` and `TOKEN_SIGNING_SECRET` match the values in your Next.js application environment)*
4. Deploy the worker:
   ```bash
   npx wrangler deploy
   ```
5. Note the assigned worker URL (e.g., `https://pacereach-dispatch-worker.your-subdomain.workers.dev`) and configure it as `DISPATCH_WORKER_URL` in your Next.js application.

---

## 5. Step 4: Next.js Web App Deployment (Vercel)

1. Push your audited repository to your private Git provider (GitHub, GitLab).
2. Import the project into [Vercel](https://vercel.com).
3. Configure all environment variables from `docs/ENVIRONMENT_VARIABLES.md`.
4. Trigger the initial build:
   - Build Command: `npm run build`
   - Output Directory: `.next`
   - Node.js Version: `20.x`
5. Attach your custom domain in **Project Settings -> Domains**.

---

## 6. Step 5: Razorpay Payment Gateway & Webhook Setup

1. In the [Razorpay Dashboard](https://dashboard.razorpay.com), generate API Keys:
   - Copy Key ID -> `RAZORPAY_KEY_ID` & `NEXT_PUBLIC_RAZORPAY_KEY_ID`.
   - Copy Key Secret -> `RAZORPAY_KEY_SECRET`.
2. Configure Webhooks under **Settings -> Webhooks**:
   - URL: `https://your-domain.com/api/payments/webhook`
   - Secret: Set your generated random secret -> `RAZORPAY_WEBHOOK_SECRET`.
   - Active Events:
     - `subscription.activated`
     - `subscription.charged`
     - `subscription.cancelled`
     - `subscription.halted`
     - `payment.captured`
     - `payment.failed`

---

## 7. Step 6: Post-Deployment Smoke Verification

Run the automated validation suite against your live environment:
```bash
# 1. Verify health probes
curl -s https://your-domain.com/api/health/live

# 2. Check database readiness
curl -s https://your-domain.com/api/health/ready

# 3. Check queue latency
curl -s https://your-domain.com/api/health/ops-summary
```
