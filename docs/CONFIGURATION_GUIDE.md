# PaceReach - Configuration & Customization Guide

This guide explains how acquiring engineering teams can customize branding, pricing plans, sending limits, email copy templates, domain names, and operational settings.

---

## 1. White-Labeling & Branding Customization

### 1.1 Brand Identity & Colors
Brand tokens and colors are centralized in `app/globals.css`:
- **Canvas / Dominant Background (60%)**: `#FAF9F5` (warm off-white foundation).
- **Secondary Surfaces & Structure (30%)**: `#FFFFFF` cards, `#F4F2EC` muted borders, and dark charcoal typography (`#18181B`).
- **Brand Accent (10%)**: `#80142B` (royal dark burgundy accent). To rebrand, adjust:
  ```css
  :root {
    --brand-primary: #80142B;       /* Change to your corporate brand color */
    --brand-primary-hover: #660D1E; /* Darkened hover variant */
    --brand-primary-subtle: #FAF0F2;/* Soft tinted background */
  }
  ```

### 1.2 Site Metadata & Page Titles
Global title tags, OpenGraph descriptions, and favicon declarations are defined in:
- `app/layout.tsx`: Root document metadata, viewport settings, and structured data schemas.
- `lib/metadata.ts`: `createPageMetadata()` helper that generates standardized SEO metadata across all public pages.

### 1.3 Navigation & Footers
- Header navigation: `components/public-nav.tsx`
- Footer links, legal disclosures, and copyright statements: `components/site-footer.tsx`

---

## 2. Pricing Plans & Quota Configuration

Pricing tiers, features, and limits are declared in `lib/plans.ts`:

```typescript
export const PLANS = [
  {
    id: "lite",
    name: "Lite",
    monthlyPrice: 9,
    annualPrice: 90,
    dailySendLimit: 50,
    maxConnectedInboxes: 1,
    features: [
      "1 connected Google Workspace mailbox",
      "50 emails / day sending capacity",
      "1 active campaign",
      "Basic deliverability warmup",
      "Dynamic personalization variables",
      "Automated follow-up sequences"
    ]
  },
  {
    id: "starter",
    name: "Starter",
    monthlyPrice: 19,
    annualPrice: 190,
    dailySendLimit: 250,
    maxConnectedInboxes: 2,
    features: [
      "2 connected Google Workspace mailboxes",
      "250 emails / day sending capacity",
      "Unlimited active campaigns",
      "4-stage automated deliverability warmup",
      "Smart inbox rotation",
      "A/B subject line testing",
      "Priority queue dispatch"
    ]
  }
];
```

To modify prices or limits:
1. Update `lib/plans.ts`.
2. Update corresponding pricing cards in `components/pricing-cards.tsx`.
3. If using Razorpay, the billing provider integration (`lib/billing/providers/razorpay.ts`) will auto-sync with the updated prices or allow you to supply custom `RAZORPAY_LITE_PLAN_ID` / `RAZORPAY_STARTER_PLAN_ID` variables in `.env`.

---

## 3. Pacing & Dispatch Intervals Customization

Pacing parameters are configured in `lib/plan-limits.ts` and `lib/campaign-queue.ts`:
- **Dispatch Cron Frequency**: Configured in `cloudflare-worker/wrangler.toml`:
  ```toml
  [triggers]
  crons = ["* * * * *"] # Runs every 1 minute
  ```
- **Batch Size**: Configured via `DISPATCH_BATCH_SIZE` in `.env` (default: 5 emails per cron execution per worker instance).
- **Delay Jitter**: Configured in `lib/plan-limits.ts` and enforced in `lib/campaign-queue.ts` (default: 40-50 seconds between successive sends from the same mailbox).

---

## 4. Legal Disclosures & Compliance Policies

All legal pages are fully editable in the `app/` directory:
- Terms of Service: `app/terms/page.tsx`
- Privacy Policy: `app/privacy/page.tsx`
- Billing & Refund Policy: `app/billing-policy/page.tsx`
- Google API Disclosure: `app/gmail-limited-use/page.tsx`
- Anti-Spam Policy: `app/anti-spam/page.tsx`
- Data Processing Addendum: `app/dpa/page.tsx`
- Cookie Policy: `app/cookie-policy/page.tsx`
- Subprocessors: `app/subprocessors/page.tsx`
- Security Disclosure: `public/.well-known/security.txt`
