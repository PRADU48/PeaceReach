# Architecture Diagram

```mermaid
flowchart TB
  subgraph Client["User Browser"]
    UI["Next.js App Router UI\n(React 19 + Tailwind v4 + Radix UI)"]
  end

  subgraph Edge["Vercel / Next.js Runtime"]
    MW["middleware.ts\n(CSP Nonce, JWT Gate, Request IDs)"]
    API["app/api/* Route Handlers\n(Auth, Campaigns, Inboxes, Billing, Admin, Health)"]
    CRONS["Vercel Daily Crons\n(/api/cron/webhooks, queue-recovery, billing)"]
    MAILER["lib/mailer.ts + lib/smtp-security.ts\n(Gmail API / Nodemailer + SSRF Guard)"]
  end

  subgraph Worker["Cloudflare Worker (1-min Cron + Tracking)"]
    CF["cloudflare-worker/src/index.ts\n(Cron Poller, /track/open, /track/click, /unsubscribe)"]
  end

  subgraph DB["Supabase / PostgreSQL"]
    PG["PostgreSQL Tables + RLS\n(User, Campaign, EmailJob, EmailLog, Billing*, QueueWorkerLease)"]
    RPC["claim_due_email_jobs RPC\n(FOR UPDATE SKIP LOCKED)"]
  end

  subgraph External["External Providers (Buyer Credentials Required)"]
    RZP["Razorpay API & Webhooks"]
    GMAIL["Google OAuth (via Supabase Auth) & Gmail API"]
    SMTP["Customer-Configured SMTP Servers"]
    TS["Cloudflare Turnstile"]
  end

  UI -->|"HTTPS + Cookie (pacereach_session_v2)"| MW
  MW --> API
  API -->|"pg.Pool / dbClient"| PG
  API -->|"Signature + Webhook Queue"| RZP
  API -->|"Siteverify"| TS
  API -->|"OAuth Connect"| GMAIL
  CRONS --> API

  CF -->|"PostgREST RPC (service_role)"| RPC
  CF -->|"POST /api/dispatch/send\n(Bearer DISPATCH_WORKER_SECRET)"| API
  API --> MAILER
  MAILER --> GMAIL
  MAILER --> SMTP
```

## Key Data Flows

1. **Campaign Send Flow:** `UI -> POST /api/campaigns/create -> POST /api/campaigns/launch -> EmailJob (PENDING) -> Cloudflare Worker Cron -> claim_due_email_jobs (SKIP LOCKED) -> POST /api/dispatch/send -> Gmail API / SMTP -> EmailLog + UsageEvent`.
2. **Billing Webhook Flow:** `Razorpay -> POST /api/payments/webhook (HMAC-SHA256) -> BillingWebhookEvent (PENDING) -> /api/cron/webhooks -> BillingSubscription / User entitlement update`.
3. **Delivery Webhook Flow:** `Provider/Relay -> POST /api/webhooks/emails (Bearer DELIVERABILITY_WEBHOOK_SECRET) -> email_events (idempotent provider_event_id) -> SuppressionEntry + cancel future EmailJob steps`.
