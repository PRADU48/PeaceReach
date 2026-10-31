# PaceReach - Environment Variables Reference

This document provides a comprehensive specification of every environment variable supported and enforced across PaceReach, detailing required scopes, security classifications, generation procedures, and safe defaults.

---

## 1. Security Classifications

- **Client-Public**: Exposed to the browser with `NEXT_PUBLIC_` prefix. Safe for public visibility.
- **Server-Private**: Secret credentials used strictly inside server-side Node.js runtime. Must never be exposed to clients or checked into source control.
- **Worker-Private**: Secret credentials configured on the Cloudflare Worker via `wrangler secret put`.

---

## 2. Variables Specification

### 2.1 Core Runtime & Cryptography

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `APP_URL` | Server-Private | Yes (Prod) | Public URL of the deployed application (e.g., `https://outreach.yourcompany.com`). |
| `JWT_SECRET` | Server-Private | Yes | 32-byte cryptographic secret used to sign session JWTs. Generate via: `openssl rand -hex 32`. |
| `ENCRYPTION_KEY` | Server-Private | Yes | Exactly 64 hex characters (32 bytes) used for AES-256-GCM encryption of mailbox tokens at rest. Generate via: `openssl rand -hex 32`. |
| `NODE_ENV` | Server-Private | Yes | `development`, `production`, or `test`. |

### 2.2 Database & Persistence (PostgreSQL / Supabase)

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Server-Private | Yes (Prod) | Connection string for transaction pooling (e.g. Supabase port `6543`). |
| `DIRECT_URL` | Server-Private | No | Direct connection string for running migrations (e.g. Supabase port `5432`). |
| `NEXT_PUBLIC_SUPABASE_URL` | Client-Public | Yes | Supabase API endpoint (e.g., `https://[project].supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Client-Public | Yes | Public Supabase anon/publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-Private | Yes | Privileged Supabase service role key for administrative backend operations. |
| `DB_SSL` | Server-Private | No | Set to `"true"` to enforce TLS on self-hosted PostgreSQL instances (defaults to true for Supabase). |
| `DB_RETRY_ATTEMPTS` | Server-Private | No | Maximum transient retry attempts (default: `3`). |
| `DB_CIRCUIT_FAILURE_THRESHOLD` | Server-Private | No | Failures before opening the circuit breaker (default: `5`). |

### 2.3 Cloudflare Worker Dispatcher & Token Tracking

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `DISPATCH_WORKER_URL` | Server-Private | Yes (Prod) | Public endpoint of the deployed Cloudflare Worker (e.g., `https://pacereach-dispatcher.yoursubdomain.workers.dev`). |
| `DISPATCH_WORKER_SECRET` | Server/Worker | Yes | Shared bearer authentication token between Next.js and Cloudflare Worker. Generate via: `openssl rand -hex 32`. |
| `TOKEN_SIGNING_SECRET` | Server/Worker | Yes | Shared secret for signing tamper-proof tracking URLs. Generate via: `openssl rand -hex 32`. |
| `DISPATCH_BATCH_SIZE` | Server/Worker | No | Number of jobs claimed per cron cycle (default: `5`). |

### 2.4 Google Cloud Console (Gmail API & OAuth 2.0)

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `GOOGLE_CLIENT_ID` | Server-Private | Yes | OAuth 2.0 Client ID created in Google Cloud Console. |
| `GOOGLE_CLIENT_SECRET` | Server-Private | Yes | OAuth 2.0 Client Secret paired with the Client ID. |
| `GOOGLE_REDIRECT_URI` | Server-Private | Yes | Authorized redirect URI: `https://[APP_URL]/api/auth/gmail/callback`. |

### 2.5 Razorpay Payment Gateway (Billing Subsystem)

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `PAYMENTS_ENABLED` | Server-Private | No | Set to `"true"` to enable paid checkout; `"false"` to disable billing during launch/testing. |
| `RAZORPAY_KEY_ID` | Server-Private | If payments | Razorpay Key ID obtained from Razorpay Dashboard. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Client-Public | If payments | Matches `RAZORPAY_KEY_ID` for loading the client-side checkout modal. |
| `RAZORPAY_KEY_SECRET` | Server-Private | If payments | Razorpay Key Secret for creating orders and verifying payments. |
| `RAZORPAY_WEBHOOK_SECRET` | Server-Private | If payments | Secret string configured in Razorpay Webhooks to sign incoming events. |

### 2.6 Cloudflare Turnstile Bot Defense

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`| Client-Public | Yes | Cloudflare Turnstile public site key rendered in signup/login forms. |
| `TURNSTILE_SECRET_KEY` | Server-Private | Yes | Cloudflare Turnstile secret key for server-side token validation. |

### 2.7 Operations, RBAC & Support

| Variable | Scope | Required | Description & Generation |
| :--- | :--- | :--- | :--- |
| `ADMIN_EMAILS` | Server-Private | Yes (Prod) | Comma-separated list of administrative emails granted `SUPER_ADMIN` role. |
| `LEGAL_SUPPORT_EMAIL` | Server-Private | Yes (Prod) | Contact email address displayed on compliance and disclosure footers. |

---

## 3. Quick Cryptographic Key Generation One-Liner

To generate all required cryptographic secrets for a new deployment, run:

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)"
echo "ENCRYPTION_KEY=$(openssl rand -hex 32)"
echo "DISPATCH_WORKER_SECRET=$(openssl rand -hex 32)"
echo "TOKEN_SIGNING_SECRET=$(openssl rand -hex 32)"
```
