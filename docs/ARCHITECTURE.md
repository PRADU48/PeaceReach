# PaceReach - System Architecture & Technical Topology

This document provides a comprehensive technical overview of the PaceReach cold outreach and deliverability management platform, its architectural layers, data flows, and subsystem interactions.

---

## 1. High-Level Architecture Topology

```
+-----------------------------------------------------------------------------------+
|                                 CLIENT TIER                                       |
|  - Modern Web Browser (React 19 Server & Client Components)                       |
|  - Content Security Policy (CSP) with dynamic per-request cryptographic nonce     |
+------------------------------------------+----------------------------------------+
                                           | HTTPS / JSON
                                           v
+-----------------------------------------------------------------------------------+
|                        EDGE & APPLICATION GATEWAY (Next.js 15)                    |
|  middleware.ts                                                                    |
|  - Dynamic Cryptographic Nonce generation (crypto.randomUUID)                     |
|  - Strict CSP Response Header composition                                         |
|  - CSRF protection & Path-based Route Protection                                  |
|  - JWT Session extraction from Secure HTTP-only cookies                           |
+---------------------+-------------------------------------+-----------------------+
                      |                                     |
                      v                                     v
+------------------------------------+   +------------------------------------------+
|       USER-FACING APPLICATION      |   |            REST API RUNTIME              |
|  - Server-Rendered App Router      |   |  - Authenticated User Endpoints          |
|  - Client Interactive Islands      |   |  - Webhook Ingestion Handlers            |
|  - Chart.js Telemetry Dashboards   |   |  - Automated Cron / Dispatch Endpoints   |
+---------------------+--------------+   +------------------+-----------------------+
                      |                                     |
                      +------------------+------------------+
                                         |
                                         v
+-----------------------------------------------------------------------------------+
|                         CORE DOMAIN BUSINESS SERVICES                             |
|  - Campaign Orchestration (`lib/campaign-queue.ts`, `lib/campaign-runtime.ts`)    |
|  - Google OAuth & Gmail API (`lib/gmail-oauth.ts`, `lib/mailer.ts`)               |
|  - Mailbox Warmup & Reputation (`lib/warmup-guidance.ts`, `lib/campaign-runtime.ts`)|
|  - Follow-Up & Reply Detection (`lib/campaign-queue.ts`, webhook engine)         |
|  - Billing & Plan Entitlements (`lib/billing/*`, `lib/plans.ts`)                  |
|  - Symmetric Token Cryptography (`lib/crypto.ts` AES-256-GCM)                     |
+---------------------+-------------------------------------+-----------------------+
                      |                                     |
         Direct SQL   |                                     | Token Exchange
                      v                                     v
+------------------------------------+   +------------------------------------------+
|         PERSISTENCE LAYER          |   |          EXTERNAL INTEGRATIONS           |
|  - PostgreSQL 15+ (Hosted/Supabase)|   |  - Google Workspace / Gmail REST APIs   |
|  - 48 Migration Evolution Path     |   |  - Razorpay Subscriptions & Webhooks     |
|  - Row Level Security (RLS)        |   |  - Cloudflare Turnstile Bot Defense      |
|  - Serverless Pooled pg Clients    |   |  - DNS Over HTTPS (SPF/DKIM/DMARC)       |
+------------------------------------+   +------------------------------------------+
                                                            ^
                                                            | HTTPS Trigger / Secret Auth
+-----------------------------------------------------------+-----------------------+
|                    AUTONOMOUS WORKER SUBSYSTEM (Cloudflare Workers)               |
|  - Scheduled Cron (`* * * * *`) Edge Event Trigger                                |
|  - Queue Polling & Batch Dispatch Coordination                                    |
|  - Cryptographic Link Tracking & Unsubscribe Endpoint Redirection                 |
+-----------------------------------------------------------------------------------+
```

---

## 2. Core Subsystems

### 2.1 Next.js 15 Application Server
- **Framework**: Next.js 15 App Router with Turbopack support.
- **Rendering Model**: Hybrid server-rendered pages (`app/`) combined with focused client islands (`components/`) for dynamic forms, analytics, and interactive campaign editors.
- **Middleware**: `middleware.ts` intercepts all HTTP traffic, injects strict Content Security Policies with per-request random nonces, verifies authentication cookies for protected routes (`/dashboard`, `/campaigns`, `/inboxes`, `/deliverability`), and enforces admin RBAC.

### 2.2 Autonomous Dispatcher Subsystem
- **Component**: `cloudflare-worker/src/index.ts`
- **Execution Model**: Cloudflare Worker running independently on Cloudflare edge network.
- **Trigger**: Every 1 minute cron schedule (`* * * * *`).
- **Operation**:
  1. Worker executes scheduled handler.
  2. Sends an authenticated POST request to the Next.js backend (`/api/dispatch/send`) using `DISPATCH_WORKER_SECRET` Bearer authentication.
  3. The Next.js dispatch service executes a database transaction with `FOR UPDATE SKIP LOCKED` on the `EmailJob` table, claiming due jobs according to sender pacing intervals (40-50s randomized jitter) and mailbox daily caps.
  4. Emails are dispatched directly through official Google Workspace REST APIs using refreshed OAuth 2.0 tokens.
  5. The job status and sender counters are updated atomically in PostgreSQL.

### 2.3 Deliverability & Tracking Engine
- **Tracking Non-Intrusiveness**: Unlike invasive tracking pixels that damage sender reputation, PaceReach implements secure click and open tracking signed with HMAC-SHA256 (`TOKEN_SIGNING_SECRET`).
- **Signature Integrity**: URLs are signed at dispatch time. When a recipient clicks a tracked link, the Cloudflare Worker validates the signature and timestamp before logging the engagement event and performing a 302 redirect. Tampered or expired links fail gracefully.
- **Reply Detection & Drip Suspension**: When a recipient replies to a campaign email, incoming webhooks or inbox pollers detect the message thread, flag the contact as `REPLIED`, and instantly halt any pending follow-up stages for that recipient.

### 2.4 Database & Persistence Architecture
- **Engine**: PostgreSQL 15+ hosted on Supabase or self-hosted PostgreSQL.
- **Connection Management**:
  - Connection pooling managed via `lib/db.ts` utilizing `pg.Pool`.
  - Tuned for serverless deployments: caps pool size in production (`max: 2`), includes automatic retry with exponential backoff (`lib/db.ts`), and features a circuit breaker to protect against connection saturation (`EMAXCONNSESSION`).
- **Data Isolation**: Row Level Security (RLS) is applied to all tenant-scoped tables (`Campaign`, `Contact`, `EmailJob`, `SmtpAccount`, `Template`), preventing any possibility of cross-user data leakage.

### 2.5 Security & Cryptographic Perimeter
- **Data-at-Rest Encryption**: OAuth 2.0 refresh tokens, SMTP passwords, and sensitive mailbox credentials stored in the `SmtpAccount` table are encrypted using AES-256-GCM authenticated encryption (`lib/crypto.ts`).
- **Key Derivation**: Cryptographic keys are loaded from environment variables (`ENCRYPTION_KEY`, 64 hex characters) and never written to logs.
- **Authentication**: Stateless JWT session tokens with tamper-proof signatures, combined with bcrypt (salt rounds 10) password hashing for local accounts.

---

## 3. Critical Data Flow Sequences

### Sequence A: Campaign Creation & Queue Dispatch
1. **User Action**: User creates campaign, attaches Google mailbox, uploads CSV contacts, defines sequence steps (initial + follow-ups), and clicks "Launch Campaign".
2. **Atomic Queueing**: The server inserts contact rows, generates `EmailJob` records scheduled for `NOW()` (or scheduled start time), and marks campaign status as `RUNNING`.
3. **Cron Trigger**: Cloudflare Worker triggers `/api/dispatch/send`.
4. **Lease Claim**: Backend queries `EmailJob` table:
   ```sql
   SELECT id FROM "EmailJob"
   WHERE status = 'QUEUED' AND "sendAt" <= NOW()
   ORDER BY "sendAt" ASC
   FOR UPDATE SKIP LOCKED
   LIMIT $1;
   ```
5. **Rate & Quota Validation**: Validates user daily send capacity against plan tier (Lite = 50/day, Starter = 250/day) and checks mailbox warming status.
6. **API Dispatch**: Google OAuth token is refreshed if expired, message is assembled into RFC 2822 MIME format, and sent via `https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send`.
7. **Post-Send Scheduling**: Next follow-up job is automatically created with `sendAt = NOW() + step.delayDays` and status `QUEUED`.

### Sequence B: Reply Halt Workflow
1. Recipient sends a reply to a cold outreach email.
2. Ingestion worker or mailbox sync detects the incoming message matching the RFC 2822 `In-Reply-To` / `References` thread ID.
3. System locates corresponding `Contact` and `Campaign`.
4. Updates contact status to `REPLIED`.
5. Cancels all pending follow-up `EmailJob` records where `contactId = contact.id AND status = 'QUEUED'`.
6. Increments campaign `repliesCount` telemetry.
