# Billing and Webhook Flow

## 1. Billing Architecture

PaceReach uses **Razorpay** for subscription billing (`lib/billing/`), gated by the `PAYMENTS_ENABLED` environment flag (`"true"` to enable paid checkout; `"false"` disables checkout cleanly without requiring Razorpay credentials).

### Plans (`lib/plans.ts` & `lib/billing/plans.ts`)
- **Lite (`lite`):** 50 emails/day, 1 inbox, no inbox rotation or warmup.
- **Starter (`starter`):** 250 emails/day, multi-inbox rotation and warmup enabled.
- **Free Beta (`FREE_BETA_ENABLED`):** Optional capped beta seat allocation (`FREE_BETA_DAILY_SEND_CAP`, default 25/day).

## 2. Checkout & Subscription Creation Flow

1. User triggers `POST /api/payments/create-order` (also aliased at `/api/payments/subscription/create`).
2. `createSubscriptionCheckoutSession()` (`lib/billing/service.ts`):
   - Calls `assertRazorpayConfigured()` (fails with `503` if keys are missing).
   - Resolves or auto-provisions the Razorpay `plan_id` via `getOrCreateRazorpayPlanId()` (`billing_provider_plans` table).
   - Creates a Razorpay subscription via `createRazorpaySubscription()`.
   - Atomically inserts `"BillingOrder"` (`PENDING`) and `"BillingSubscription"` (`PENDING`, `subscriptionMode: 'provider_backed'`) inside `dbClient.$transaction`.
3. Client completes Razorpay Checkout and calls `POST /api/payments/verify`, which verifies the HMAC-SHA256 subscription signature (`verifyRazorpaySubscriptionSignature`).

## 3. Webhook Ingestion & Idempotency

1. Razorpay sends events to `POST /api/payments/webhook`.
2. Route enforces payload size limit (`128 KB`), IP rate limit (`60 / 15m`), and presence of `x-razorpay-signature`.
3. `enqueueWebhookEvent()` verifies the raw body HMAC-SHA256 signature against `RAZORPAY_WEBHOOK_SECRET` (and optional `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` for zero-downtime secret rotation) using `timingSafeEqual`.
4. Events are persisted to `"BillingWebhookEvent"` with idempotency keys (`eventId` / `idempotencyKey`) to prevent duplicate processing.
5. `/api/cron/webhooks` (and inline/admin triggers) process pending webhook events under a `"QueueWorkerLease"` (`billing-webhook-queue`), with exponential retry backoff (`min(60, 5 * 2^(attempt-1))` minutes, max 8 attempts).

## 4. State Machine & Entitlements

- `lib/billing/state-machine.ts` and `lib/billing/policy.ts` govern valid transitions (`PENDING`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`, `CANCEL_PENDING`).
- `resolveBillingEntitlement()` grants quota **only** for `ACTIVE` (or `CANCEL_PENDING` before `effectiveAt`) subscriptions with a valid plan ID; unknown plans or `PAST_DUE`/`EXPIRED` states fail closed with `0` daily quota.
- Manual/prepaid admin overrides (`manual_prepaid`) are clamped to a maximum of 250 emails/day and audited in `"AdminAuditLog"` and `"BillingAuditLog"`.

> **Verification Note:** Unit tests in `lib/billing/*.test.ts` pass using mocked Razorpay responses. Live Razorpay checkout and live webhook delivery are **NOT VERIFIED**.
