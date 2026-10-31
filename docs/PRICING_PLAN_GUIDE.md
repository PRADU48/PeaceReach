# PaceReach - Pricing & Plan Configuration Guide

This guide details the subscription tiers, quota enforcement architecture, promotional code engine, and step-by-step customization procedures for managing commercial plans in PaceReach.

---

## 1. Commercial Plan Catalog Matrix

The canonical plan definitions are configured in [`lib/plans.ts`](lib/plans.ts):

| Feature / Limit | Lite Plan | Starter Plan |
| :--- | :--- | :--- |
| **Monthly Price** | **$9 / month** | **$19 / month** |
| **Annual Price** | **$90 / year** (Save 17%) | **$190 / year** (Save 17%) |
| **Connected Inboxes** | **1 Inbox** (Google Workspace OAuth / SMTP) | **2 Inboxes** (with queue rotation) |
| **Daily Email Cap** | **50 emails / day** | **250 emails / day** |
| **Active Campaigns** | 1 Active Campaign | **Unlimited Campaigns** |
| **Contact Database** | Unlimited Contacts | Unlimited Contacts |
| **Inbox Warmup** | Not Included | **Automated 4-Stage Warmup** |
| **Multi-Inbox Rotation**| Not Included | **Automated Load Distribution** |
| **A/B Testing** | Not Included | **A/B Subject & Body Testing** |
| **Deliverability Audit**| SPF / DKIM / DMARC Diagnostics | SPF / DKIM / DMARC Diagnostics |
| **Spam Keyword Scan** | Pre-flight Content Checks | Pre-flight Content Checks |

---

## 2. Quota Enforcement Architecture

Plan entitlements and limits are enforced at multiple defensive layers:

### Layer 1: Client & UI Surface Gating
- UI components consult `plan.capabilities` to conditionally render feature controls.
- [`components/pricing-cards.tsx`](components/pricing-cards.tsx) dynamically displays plan pricing, billing cycle toggles, and feature highlights.

### Layer 2: API Route Guards
- Campaign launch (`/api/campaigns/launch`): Checks active campaign count against `plan.limits.active_campaigns`.
- Inbox creation (`/api/inboxes`): Verifies existing mailbox count against `plan.limits.inboxes` before allowing new connections.

### Layer 3: Queue Dispatch & Sending Limits
- [`lib/billing/policy.ts`](lib/billing/policy.ts): Resolves active user entitlement and calculates daily quota.
- When daily send volume reaches the plan quota (50 on Lite, 250 on Starter), the autonomous dispatch worker pauses job execution until the 24-hour UTC window resets.
- Fail-closed security: If a user has an invalid, expired, or unknown plan, entitlement fails closed to **zero daily quota**.

---

## 3. Razorpay Subscription Lifecycle & Plan Provisioning

PaceReach includes automated Razorpay plan provisioning in [`lib/billing/providers/razorpay.ts`](lib/billing/providers/razorpay.ts):

1. **Auto-Provisioning**:
   - When a user selects a plan and billing cycle, the system checks whether a corresponding plan exists in the local database mapping table (`BillingProviderPlan`).
   - If missing, it automatically calls the Razorpay API to create the plan (`lite_monthly`, `lite_yearly`, `starter_monthly`, `starter_yearly`) with the exact amount from `lib/plans.ts` and saves the resulting `plan_...` ID.
2. **Checkout Signing**:
   - Creates a subscription on Razorpay and issues an HMAC-signed security nonce for the client-side checkout modal.
3. **Signature Verification**:
   - On completion, `POST /api/payments/verify` verifies the signature using:
     `HMAC_SHA256(razorpay_payment_id + "|" + razorpay_subscription_id, RAZORPAY_KEY_SECRET)`
4. **Recurring Webhooks**:
   - Razorpay delivers `subscription.charged` webhooks upon renewal.
   - The webhook updates `BillingSubscription.renewalDate` and records the receipt in `BillingPayment`.

---

## 4. Promotional Codes & Trial Engine

Configured in [`lib/payment-promotions.ts`](lib/payment-promotions.ts):

- Allows configuring discount promo codes or temporary trial extensions.
- In production, promo codes are loaded from the environment variable `PROMO_CODES_JSON`:
  ```json
  [
    {
      "code": "FOUNDER2026",
      "planId": "starter",
      "billingCycle": "monthly",
      "trialDays": 14,
      "maxRedemptions": 50
    }
  ]
  ```
- The checkout engine checks code validity, max redemptions, and user redemption uniqueness before applying benefits.

---

## 5. How to Customize Plans, Pricing, and Limits

### Step 1: Modify Plan Catalog in `lib/plans.ts`
Edit the `PLANS` array:
```typescript
export const PLANS: Plan[] = [
  {
    id: "lite",
    name: "Lite",
    price_monthly: 12,    // Change monthly price
    price_yearly: 120,     // Change annual price
    limits: {
      inboxes: 1,
      emails_per_day: 75,  // Change daily cap
      active_campaigns: 1,
      contacts: null,
      prospect_uploads: null
    },
    ...
  }
];
```

### Step 2: Update Database Type Constraints
If adding a completely new plan ID (e.g., `pro`):
1. Add `"pro"` to `PlanId` union in `lib/plans.ts`:
   ```typescript
   export type PlanId = "lite" | "starter" | "pro";
   ```
2. Create a new Supabase migration in `supabase/migrations/` to update database check constraints on `beta_access` and `BillingSubscription`.
3. Update `lib/billing/plans.ts` and `lib/billing/policy.ts` to define entitlements for the new tier.

### Step 3: Run the Billing Test Suite
Whenever plans or pricing are modified, run the test suite to verify all entitlements, signatures, and limit policies:
```bash
npm run test:billing
```

---
*© 2026 PaceReach. Commercial Source Code License.*
