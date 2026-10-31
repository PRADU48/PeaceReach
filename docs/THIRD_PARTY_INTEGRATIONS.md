# PaceReach - Third-Party Integrations Guide

This document details every external service integration implemented in PaceReach, including architectural roles, required account types, API scopes, and configuration requirements.

---

## 1. Integrations Matrix

| Provider | Purpose in Architecture | Client / SDK | Authentication Method |
| :--- | :--- | :--- | :--- |
| **Google Cloud / Gmail** | Mailbox connection & native email dispatch | REST / `node-fetch` | OAuth 2.0 with offline refresh tokens |
| **Supabase** | PostgreSQL persistence, connection pooling & auth | `@supabase/supabase-js`, `pg` | JWT & Service Role Key |
| **Razorpay** | Subscription billing, customer management & webhooks | `razorpay` Node SDK | API Key ID + Secret + Webhook HMAC |
| **Cloudflare Workers** | Cron-triggered autonomous email dispatch | Wrangler CLI / Fetch | Bearer Shared Secret |
| **Cloudflare Turnstile** | Non-intrusive CAPTCHA bot mitigation | Client Script + REST | Site Key + Secret Key |

---

## 2. Google Cloud Platform & Gmail API Integration

### 2.1 Why Native Gmail API?
PaceReach bypasses traditional SMTP ports (25, 465, 587) in favor of the official Google Workspace Gmail REST API (`/gmail/v1/users/me/messages/send`).
- **Reputation Benefits**: Emails sent via official Gmail REST API are treated by Google mail servers as native authenticated workspace communications rather than third-party relay traffic.
- **Header Integrity**: Automatically signs emails with domain-level DKIM configured in Google Workspace.

### 2.2 Required Scopes
- `https://www.googleapis.com/auth/gmail.send`: Permits sending emails on behalf of the connected user.
- `https://www.googleapis.com/auth/gmail.readonly`: Used to read message threads and detect recipient replies for automated follow-up halts.
- `https://www.googleapis.com/auth/gmail.modify`: Used to mark messages as read and manage outreach labels.
- `https://www.googleapis.com/auth/userinfo.email`: Verifies connected mailbox address.

### 2.3 OAuth Refresh Token Storage
Google OAuth refresh tokens never expire unless explicitly revoked. When received, the payload is serialized and encrypted via AES-256-GCM before storage in the `SmtpAccount` table (`encryptedPassword` field).

---

## 3. Supabase Integration

### 3.1 Connection Architecture
- **Transaction Pooler (Port 6543)**: PaceReach connects to Supabase via the Supavisor connection pooler in transaction mode. This prevents serverless connection exhaustion across Next.js API routes.
- **Session Direct Connection (Port 5432)**: Used exclusively during migration executions (`npx supabase db push`) where DDL transactions require session-level locks.

### 3.2 Row Level Security (RLS)
All database tables enforce RLS:
```sql
ALTER TABLE "Campaign" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can only access their own campaigns"
ON "Campaign" FOR ALL
USING (auth.uid() = user_id);
```

---

## 4. Razorpay Payment Gateway Integration

### 4.1 Plan Auto-Provisioning
PaceReach includes intelligent plan synchronization in `lib/billing/providers/razorpay.ts`:
- If configured plan IDs (`RAZORPAY_LITE_PLAN_ID`, `RAZORPAY_STARTER_PLAN_ID`) are absent, the platform automatically creates the corresponding recurring subscription plans in Razorpay on the first checkout attempt and stores the provider plan mapping in PostgreSQL (`BillingProviderPlan` table).

### 4.2 Webhook Verification
Incoming webhooks from Razorpay are verified using HMAC-SHA256:
```typescript
const expectedSignature = crypto
  .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
  .update(rawBody)
  .digest("hex");
```
Only webhooks passing cryptographic verification are processed.

---

## 5. Cloudflare Turnstile Bot Defense

- Rendered seamlessly on `/signup` and `/login` pages without user-friction puzzles.
- Validated server-side via `https://challenges.cloudflare.com/turnstile/v0/siteverify`.
- Dynamically respects Next.js strict Content Security Policy nonces.
