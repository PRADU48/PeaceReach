# PaceReach - REST API Reference

This document provides an exhaustive reference catalog of all 68 REST API endpoints in PaceReach, detailing HTTP methods, authentication requirements, request payloads, responses, and functional domains.

---

## 1. Authentication Mechanisms & Security Headers

All protected endpoints enforce one of five distinct authorization strategies:

1. **User Session (Cookie-based)**:
   - Secure HTTP-only session cookie (`pacereach_session` / `session_token`).
   - Verified on edge middleware (`middleware.ts`) and route handlers via `lib/page-auth.ts` / `lib/api-access.ts`.
2. **Bearer Token Authentication**:
   - Header: `Authorization: Bearer <JWT_SECRET_OR_USER_TOKEN>`.
   - Used for programmatic client interactions and mobile/API clients.
3. **Internal Subsystem Secret (Dispatch Worker)**:
   - Header: `Authorization: Bearer <DISPATCH_WORKER_SECRET>`.
   - Strictly required for autonomous dispatch calls (`/api/dispatch/send`) invoked by the Cloudflare Worker edge dispatcher.
4. **Scheduled Cron Authentication**:
   - Header: `Authorization: Bearer <CRON_SECRET>`.
   - Enforced by `lib/cron-auth.ts` on all scheduled maintenance routes (`/api/cron/*`).
5. **HMAC Webhook Signatures**:
   - Header: `X-Razorpay-Signature: <HMAC_SHA256_HEX>`.
   - Verified using `lib/billing/razorpay-client.ts` with constant-time equality check against `RAZORPAY_WEBHOOK_SECRET`.

---

## 2. Authentication & Identity Routes

### `POST /api/auth/signup`
Registers a new tenant user.
- **Auth**: Public (Protected by Cloudflare Turnstile token).
- **Body**: `{ "email": "user@domain.com", "password": "SecurePassword123!", "cfToken": "<TURNSTILE_TOKEN>" }`
- **Response**: `200 OK` sets session cookie and returns user record; `400` validation failure; `409` conflict.

### `POST /api/auth/login`
Authenticates an existing tenant user.
- **Auth**: Public (Rate-limited, email enumeration-resistant).
- **Body**: `{ "email": "user@domain.com", "password": "SecurePassword123!" }`
- **Response**: `200 OK` sets HTTP-only session cookie; `401 Unauthorized` for invalid credentials.

### `POST /api/auth/logout` | `GET /api/auth/logout`
Terminates the active session and clears auth cookies.
- **Auth**: User Session.
- **Response**: `200 OK` clears session cookie and redirects or returns `{ "success": true }`.

### `POST /api/auth/forgot-password`
Initiates a password reset flow by generating a secure time-bounded reset token.
- **Auth**: Public.
- **Body**: `{ "email": "user@domain.com" }`
- **Response**: `200 OK` `{ "success": true, "message": "If the account exists, an email has been dispatched." }`.

### `POST /api/auth/reset-password`
Resets the tenant user password using a verified reset token.
- **Auth**: Public.
- **Body**: `{ "token": "<HEX_TOKEN>", "password": "NewSecurePassword123!" }`
- **Response**: `200 OK` updates password hash; `400 Bad Request` if token is expired or invalid.

### `GET /api/auth/gmail`
Initiates the Google OAuth 2.0 flow with minimal Gmail send scope (`https://www.googleapis.com/auth/gmail.send`).
- **Auth**: User Session.
- **Response**: `302 Found` redirects user to Google Consent Screen.

### `GET /api/auth/gmail/callback`
Handles the OAuth redirect from Google, exchanges authorization code for refresh tokens, encrypts tokens with AES-256-GCM, and attaches the mailbox to the user workspace.
- **Auth**: Public (Protected via state nonce).
- **Query**: `?code=<OAUTH_CODE>&state=<CSRF_STATE>`
- **Response**: `302 Found` redirects back to `/inboxes?success=gmail_connected`.

### `GET /api/auth/oauth/google`
Initiates Google Single Sign-On (SSO) authentication for user accounts.
- **Auth**: Public.
- **Response**: `302 Found` redirects to Google OAuth endpoint.

### `GET /api/auth/oauth/callback` | `GET /api/auth/callback/google`
Handles OAuth 2.0 callback for Google SSO user login, verifies tenant seat capacity, and issues session cookie.
- **Auth**: Public.
- **Response**: `302 Found` to `/dashboard` or `/onboarding`.

---

## 3. Campaigns & Follow-up Sequencer Routes

### `GET /api/campaigns`
Lists all cold email campaigns for the authenticated tenant workspace with aggregate status metrics.
- **Auth**: User Session.
- **Response**: `200 OK` `{ "campaigns": [ ... ] }`.

### `GET /api/campaigns/[id]`
Retrieves detailed status, lead list, schedule, and step sequence for a specific campaign.
- **Auth**: User Session (Tenant RLS isolation enforced).
- **Response**: `200 OK` `{ "campaign": { ... }, "leads": [ ... ] }`; `404` if not found.

### `POST /api/campaigns/create`
Creates a draft campaign with target lead list, personalized merge tags, and multi-step sequence definitions.
- **Auth**: User Session.
- **Body**: `{ "name": "Q3 SaaS Outbound", "steps": [ { "stepNumber": 1, "subject": "Quick inquiry", "body": "Hi {{name}}...", "delayDays": 0 } ] }`
- **Response**: `201 Created` `{ "success": true, "campaignId": "uuid" }`.

### `POST /api/campaigns/check`
Pre-flight safety analysis on draft campaigns: validates SPF/DKIM/DMARC health, inspects copy for high-risk spam keywords, and checks recipient volume against remaining daily quota.
- **Auth**: User Session.
- **Body**: `{ "campaignId": "uuid", "leadCount": 150 }`
- **Response**: `200 OK` `{ "safe": true, "checks": { "quotaOk": true, "spamScore": 0, "dnsHealthy": true } }`.

### `POST /api/campaigns/launch`
Transitions a campaign from draft to `ACTIVE` and populates the outbound queue jobs. Enforces plan quota restrictions (Lite: max 1 active campaign; Starter: unlimited).
- **Auth**: User Session.
- **Body**: `{ "campaignId": "uuid" }`
- **Response**: `200 OK` `{ "success": true, "enqueuedJobs": 45 }`; `403` if plan limit reached.

---

## 4. Mailboxes & Inboxes Routes

### `GET /api/inboxes`
Lists all connected mailboxes (Google Workspace OAuth and custom SMTP) with connection status, provider type, and daily send limits.
- **Auth**: User Session.
- **Response**: `200 OK` `{ "smtpAccounts": [ ... ], "inboxLimit": 1 }`.

### `POST /api/inboxes`
Registers or updates a custom SMTP mailbox with host, port, username, credentials (encrypted with AES-256-GCM), and from-email address.
- **Auth**: User Session (Enforces max connected inboxes: 1 on Lite, 2 on Starter).
- **Body**: `{ "host": "smtp.domain.com", "port": 587, "username": "sales@domain.com", "password": "...", "fromEmail": "sales@domain.com", "secure": false }`
- **Response**: `200 OK` `{ "success": true, "id": "uuid" }`.

### `DELETE /api/inboxes`
Removes a connected mailbox and cancels any pending queue jobs assigned to that inbox.
- **Auth**: User Session.
- **Query**: `?id=<MAILBOX_UUID>`
- **Response**: `200 OK` `{ "success": true }`.

### `POST /api/inboxes/test`
Sends a non-persisted diagnostic ping or verification test message to ensure credentials and socket timeouts function properly.
- **Auth**: User Session.
- **Body**: `{ "id": "<MAILBOX_UUID>" }`
- **Response**: `200 OK` `{ "success": true, "messageId": "<...>" }`.

---

## 5. Queue & Autonomous Dispatch Routes

### `POST /api/dispatch/send`
Autonomous queue batch processor invoked by the Cloudflare Worker edge cron. Acquires PostgreSQL advisory locks (`pg_try_advisory_xact_lock`), claims pending queue jobs, dispatches messages via Gmail API or SMTP, updates rate limits, and schedules follow-up steps.
- **Auth**: Dispatch Worker Secret (`Authorization: Bearer <DISPATCH_WORKER_SECRET>`).
- **Body**: `{ "batchSize": 5 }`
- **Response**: `200 OK` `{ "processed": 5, "dispatched": 5, "failed": 0, "remaining": 12 }`.

---

## 6. Deliverability, Compliance & Verification Routes

### `GET /api/domain/health`
Performs live DNS lookups on the tenant sending domain to verify SPF, DKIM, and DMARC alignment.
- **Auth**: User Session.
- **Query**: `?domain=company.com`
- **Response**: `200 OK` `{ "domain": "company.com", "spf": { "valid": true, "record": "v=spf1 include:_spf.google.com ~all" }, "dmarc": { "valid": true }, "dkim": { "valid": true } }`.

### `GET /api/deliverability/overview`
Returns workspace deliverability metrics, including aggregate bounce rate, reply rate, open tracking stats, and spam complaints.
- **Auth**: User Session.
- **Response**: `200 OK` `{ "metrics": { "bounceRate": 0.012, "replyRate": 0.084 } }`.

### `GET /api/deliverability/suppressions` | `POST /api/deliverability/suppressions`
Manages the workspace suppression list (unsubscribes, hard bounces, spam complaints). `GET` lists entries; `POST` manually adds an email to block future sends.
- **Auth**: User Session.
- **Response**: `200 OK` `{ "suppressions": [ ... ] }`.

### `GET /api/compliance/verify-email`
Verifies recipient email syntax, disposable domain detection, and DNS MX existence before sequence scheduling.
- **Auth**: Public / User Session.
- **Query**: `?email=prospect@domain.com`
- **Response**: `200 OK` `{ "valid": true, "mxFound": true, "isDisposable": false }`.

### `GET /api/unsubscribe` | `POST /api/unsubscribe`
One-click unsubscribe endpoint complying with RFC 8058 (`List-Unsubscribe=One-Click`). Automatically updates suppression tables and cancels pending sequence steps for that lead.
- **Auth**: Public (Signed token or prospect ID parameter).
- **Response**: `200 OK` HTML confirmation page or `{ "unsubscribed": true }`.

---

## 7. Billing & Subscription Routes (Razorpay Engine)

### `POST /api/payments/create-order` | `POST /api/payments/subscription/create`
Initializes a subscription checkout session for `lite` or `starter` plans. Resolves or provisions the Razorpay Plan ID, generates internal order tracking IDs, and signs checkout nonces.
- **Auth**: User Session (Requires accepted legal terms).
- **Body**: `{ "planId": "lite" | "starter", "billingCycle": "monthly" | "yearly", "promoCode": "OPTIONAL" }`
- **Response**: `200 OK` `{ "key_id": "...", "subscription_id": "sub_...", "amount": 900, "currency": "USD", "checkout_nonce": "..." }`.

### `POST /api/payments/verify`
Verifies client-side Razorpay payment completion signature using HMAC-SHA256 (`payment_id|subscription_id`), creates `BillingPayment` log, and activates subscription entitlements.
- **Auth**: User Session.
- **Body**: `{ "razorpay_payment_id": "pay_...", "razorpay_subscription_id": "sub_...", "razorpay_signature": "...", "checkout_nonce": "..." }`
- **Response**: `200 OK` `{ "success": true, "planId": "lite", "status": "ACTIVE" }`.

### `GET /api/payments/history`
Retrieves past payment receipts, invoices, and billing order history for the authenticated tenant.
- **Auth**: User Session.
- **Response**: `200 OK` `{ "payments": [ ... ] }`.

### `POST /api/payments/subscription/cancel`
Schedules subscription cancellation at the end of the current billing period or immediately.
- **Auth**: User Session.
- **Body**: `{ "immediate": false }`
- **Response**: `200 OK` `{ "success": true, "cancelAtPeriodEnd": true }`.

### `POST /api/payments/subscription/change`
Handles upgrades or downgrades between `lite` and `starter` plans with prorated billing adjustments.
- **Auth**: User Session.
- **Body**: `{ "targetPlanId": "starter", "billingCycle": "yearly" }`
- **Response**: `200 OK` `{ "success": true }`.

### `POST /api/payments/webhook`
Consumes server-to-server webhook events from Razorpay (`subscription.charged`, `subscription.halted`, `payment.failed`, `subscription.cancelled`). Validates signature using `RAZORPAY_WEBHOOK_SECRET` with replay attack prevention and idempotent event recording.
- **Auth**: Razorpay HMAC Signature (`X-Razorpay-Signature`).
- **Response**: `200 OK` `{ "received": true }`.

---

## 8. Webhook Ingestion Routes

### `POST /api/webhooks/delivery`
Ingests email delivery telemetry events (opens, link clicks, soft bounces).
- **Auth**: HMAC Signature or Worker Token.
- **Response**: `200 OK` `{ "status": "recorded" }`.

### `POST /api/webhooks/emails`
Processes inbound email signals and automated reply detection. When a prospect replies, marks the sequence step as replied and cancels subsequent scheduled follow-ups.
- **Auth**: HMAC Signature / Webhook Secret.
- **Response**: `200 OK` `{ "handled": true }`.

---

## 9. Cron & Automated Scheduled Maintenance Routes

All cron routes require `Authorization: Bearer <CRON_SECRET>` or Next.js internal cron headers.

### `GET /api/cron/billing`
Daily billing reconciliation: scans subscriptions, repairs state inconsistencies against provider records, and downgrades accounts that exceeded grace periods.
- **Auth**: Cron Secret.
- **Response**: `200 OK` `{ "success": true, "result": { "scanned": 5, "repaired": 0 } }`.

### `GET /api/cron/queue-recovery`
Recovers stuck dispatch jobs: resets jobs that remained in `processing` state for > 15 minutes due to network termination, and flags permanent failures exceeding maximum retry limits.
- **Auth**: Cron Secret.
- **Response**: `200 OK` `{ "recovered": 2, "failed": 0 }`.

### `GET /api/cron/warmup`
Advances automated mailbox warmup schedules through the 4 progressive volume stages.
- **Auth**: Cron Secret.
- **Response**: `200 OK` `{ "warmed": 3 }`.

### `GET /api/cron/webhooks`
Cleans up expired webhook idempotent deduplication logs older than 14 days.
- **Auth**: Cron Secret.
- **Response**: `200 OK` `{ "pruned": 140 }`.

---

## 10. Admin & Platform Operations Control Plane

All `/api/admin/*` endpoints require super-admin privileges verified via `lib/rbac.ts` and `lib/admin-access.ts`.

### `GET /api/admin` | `GET /api/admin/overview`
Returns global platform overview statistics: total active workspaces, connected inboxes, queued messages, and revenue metrics.
- **Auth**: Super Admin.

### `GET /api/admin/audit`
Returns the immutable system audit log of administrative actions, user logins, and sensitive operational commands.
- **Auth**: Super Admin.

### `GET /api/admin/billing`
Provides administrative billing overview across all customer workspaces.
- **Auth**: Super Admin.

### `POST /api/admin/billing/attach-provider-subscription`
Manually associates an existing provider subscription ID with a workspace account for customer support.
- **Auth**: Super Admin.

### `POST /api/admin/billing/manual-prepaid`
Grants manual prepaid entitlement overrides to a tenant account.
- **Auth**: Super Admin.

### `POST /api/admin/billing/reconcile`
Manually triggers an immediate billing reconciliation across all tenant subscriptions.
- **Auth**: Super Admin.

### `GET /api/admin/compliance/search` | `POST /api/admin/compliance/action`
Searches tenant accounts for compliance flags (spam rates > 0.1%, excessive bounces) and executes administrative suspension or warning notices.
- **Auth**: Super Admin.

### `GET /api/admin/cron`
Returns the status, last execution timestamp, and error rate of all scheduled crons.
- **Auth**: Super Admin.

### `GET /api/admin/free-beta` | `POST /api/admin/free-beta`
Manages beta user limits, reserved founder seats, and waitlist allocations when free beta mode is enabled.
- **Auth**: Super Admin.

### `GET /api/admin/queue` | `POST /api/admin/queue/recover`
Inspects real-time queue depths, dead-letter jobs, and triggers emergency manual recovery for stuck batches.
- **Auth**: Super Admin.

### `GET /api/admin/system` | `POST /api/admin/system`
System diagnostic controls: toggles maintenance mode, inspects server environment preflight status, and checks DB transaction pool saturation.
- **Auth**: Super Admin.

---

## 11. Health, User Profile & System Routes

### `GET /api/health` | `GET /api/health/live` | `GET /api/health/ready`
Liveness and readiness probes for orchestrators (Vercel, Docker, Kubernetes). Verifies edge execution, process uptime, and database connectivity.
- **Auth**: Public.
- **Response**: `200 OK` `{ "status": "healthy", "timestamp": 1741790000000 }`.

### `GET /api/health/ops-summary`
High-level summary of database latency, queue backlogs, and recent error rates for monitoring dashboards.
- **Auth**: Public / Internal.
- **Response**: `200 OK` `{ "db": "connected", "queueLagMs": 120 }`.

### `GET /api/db/health`
Detailed PostgreSQL connection pool diagnostic, verifying active connections, idle connections, and transaction timeouts.
- **Auth**: Public / Admin.

### `GET /api/me` | `GET /api/me/plan`
Returns profile, email, assigned roles, and current plan entitlements for the authenticated session.
- **Auth**: User Session.

### `POST /api/me/legal-acceptance`
Records immutable timestamp and IP address when a tenant user accepts Terms of Service and Privacy Policy.
- **Auth**: User Session.

### `GET /api/onboarding/progress`
Returns onboarding steps completed by the user (mailbox connected, campaign drafted, DNS verified).
- **Auth**: User Session.

### `GET /api/templates` | `POST /api/templates` | `DELETE /api/templates`
CRUD operations for reusable campaign email templates.
- **Auth**: User Session.

### `GET /api/warmup`
Returns automated warmup stats for the user mailboxes (current stage, sent today, warmup inbox health score).
- **Auth**: User Session.

### `POST /api/feature-center`
Feedback and feature request submission endpoint.
- **Auth**: User Session.

### `POST /api/debug/reset-site`
Development-only helper to flush local test stores. Fails closed (`403 Forbidden`) in production environments.
- **Auth**: Dev only.

---
*© 2026 PaceReach. Commercial Source Code License.*
