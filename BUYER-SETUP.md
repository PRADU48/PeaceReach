# Buyer Deployment & Operations Setup Guide

**Target Reader**: Technical Lead / Systems Engineer / DevOps Engineer (Acquiring Organization)  
**Platform**: PaceReach Platform Source Code  
**Prerequisites**: Node.js 18+ or 20+ LTS, npm 9+, Git, OpenSSL  

---

## 1. Quick Start: Local Development

### Step 1: Install Dependencies
Inside the project root:
```bash
npm install
```

### Step 2: Configure Environment Variables
Copy the template configuration:
```bash
cp .env.example .env
```

Generate 32-byte cryptographic hex keys using `openssl`:
```bash
# Generate JWT Secret
openssl rand -hex 32

# Generate AES Token Encryption Key (must be exactly 64 hex characters / 32 bytes)
openssl rand -hex 32

# Generate Dispatch Worker Shared Secret
openssl rand -hex 32
```
Paste the generated strings into `JWT_SECRET`, `ENCRYPTION_KEY`, and `DISPATCH_WORKER_SECRET` in your `.env`.

### Step 3: Run Typecheck and Verification
```bash
npm run typecheck
npm run lint
```
Both commands must pass with **0 errors**.

### Step 4: Launch Local Development Server
```bash
npm run dev
```
Navigate to `http://localhost:3000`.

---

## 2. Supabase & Database Setup

The application uses PostgreSQL with Row Level Security (RLS) policies.

### Option A: Using Hosted Supabase (Recommended)
1. Sign up at [supabase.com](https://supabase.com) and create a new project.
2. In **Project Settings -> Database**, retrieve:
   - **Transaction Pooler Connection String** (Port 6543) $\rightarrow$ Set to `DATABASE_URL`
   - **Direct Connection String** (Port 5432) $\rightarrow$ Set to `DIRECT_URL`
3. In **Project Settings -> API**, copy:
   - `Project URL` $\rightarrow$ Set to `NEXT_PUBLIC_SUPABASE_URL`
   - `anon / public key` $\rightarrow$ Set to `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role key` $\rightarrow$ Set to `SUPABASE_SERVICE_ROLE_KEY`
4. Apply all 48 database migrations:
   ```bash
   # Using Supabase CLI:
   npx supabase link --project-ref your-project-ref
   npx supabase db push
   # Or execute the SQL files in supabase/migrations/ sequentially against your database
   ```
5. Test database connectivity:
   ```bash
   npm run check:db
   ```

---

## 3. Google OAuth 2.0 & Gmail API Setup

To allow users to connect their Google Workspace or Gmail accounts for cold outreach:

1. Open the [Google Cloud Console](https://console.cloud.google.com).
2. Create a new project (e.g., `YourCompany-Outreach`).
3. Enable the **Gmail API** in **APIs & Services -> Library**.
4. Go to **APIs & Services -> OAuth consent screen**:
   - Choose **User Type**:
     - *Internal*: If only users within your Google Workspace organization will connect. No verification required.
     - *External*: If public users will connect. Requires standard Google app verification.
   - Add scopes:
     - `https://www.googleapis.com/auth/gmail.send`
     - `https://www.googleapis.com/auth/gmail.readonly`
     - `https://www.googleapis.com/auth/gmail.modify`
5. Go to **APIs & Services -> Credentials**:
   - Create **OAuth client ID** $\rightarrow$ Web application.
   - Set **Authorized redirect URIs** to:
     - Local: `http://localhost:3000/api/auth/google/callback`
     - Production: `https://yourdomain.com/api/auth/google/callback`
6. Copy the Client ID and Client Secret into `.env`:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`

---

## 4. Razorpay Payment Gateway Setup

1. Log in to [dashboard.razorpay.com](https://dashboard.razorpay.com).
2. In **Settings -> API Keys**, generate your **Key ID** and **Key Secret**.
   - Set `RAZORPAY_KEY_ID` and `NEXT_PUBLIC_RAZORPAY_KEY_ID`
   - Set `RAZORPAY_KEY_SECRET`
3. In **Settings -> Webhooks**, click **Add New Webhook**:
   - Webhook URL: `https://yourdomain.com/api/payments/webhook`
   - Secret: Generate a random string and set it in `RAZORPAY_WEBHOOK_SECRET`
   - Active Events:
     - `subscription.activated`
     - `subscription.charged`
     - `subscription.cancelled`
     - `subscription.halted`
     - `payment.captured`
     - `payment.failed`
4. Plan auto-provisioning:
   - The platform auto-creates Razorpay subscription plans upon the first checkout transaction using the internal configurations in `lib/billing/plans.ts`.

---

## 5. Cloudflare Worker Deployment (Autonomous Dispatcher)

The queue dispatcher triggers every 2 minutes to send queued campaign emails with deliverability ramps.

1. Navigate to the worker directory:
   ```bash
   cd cloudflare-worker
   npm install
   ```
2. Authenticate Wrangler CLI to your Cloudflare account:
   ```bash
   npx wrangler login
   ```
3. Set your worker secrets in Cloudflare:
   ```bash
   npx wrangler secret put DISPATCH_WORKER_SECRET
   npx wrangler secret put TOKEN_SIGNING_SECRET
   ```
   *(Ensure `DISPATCH_WORKER_SECRET` matches the value in your Next.js app `.env`)*
4. Deploy the worker:
   ```bash
   npx wrangler deploy
   ```
5. In your Next.js `.env`, set:
   ```env
   DISPATCH_WORKER_URL=https://pacereach-dispatch-worker.[your-subdomain].workers.dev
   ```

---

## 6. Cloudflare Turnstile (Bot Protection)

1. In your Cloudflare dashboard, go to **Turnstile**.
2. Add a site for your domain.
3. Add the keys to `.env`:
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
   - `TURNSTILE_SECRET_KEY`

---

## 7. Production Deployment Checklist

- [ ] All required variables in `.env` are filled out without placeholders.
- [ ] Database migrations applied (`npm run db:setup`).
- [ ] Google OAuth redirect URI matches your live domain.
- [ ] Razorpay webhook URL configured and verified with test payment.
- [ ] Cloudflare Worker deployed and cron trigger active.
- [ ] Custom domain DNS (SPF, DKIM, DMARC) configured for sending domains.
- [ ] Build succeeds: `npm run build`.
