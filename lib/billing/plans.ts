/**
 * Internal SaaS billing plans — USD pricing source of truth.
 *
 * Rules:
 * - These IDs are what gets stored in the database (User.currentPlanId, BillingSubscription.currentPlanId)
 * - Payment providers (currently Razorpay) map TO these IDs, never the reverse
 * - Feature gating and permission checks read from this file, not from any payment provider
 * - priceCents is in USD cents (900 = $9.00)
 */

export const BILLING_PLANS = {
  lite: {
    id: "lite" as const,
    name: "Lite",
    currency: "USD",
    interval: "month" as const,
    priceCents: 900,
    yearlyPriceCents: 9000,
    features: [
      "1 inbox",
      "50 emails/day",
      "1 active campaign",
      "Cold email sequences",
      "Automated follow-ups",
      "Basic personalization",
      "Email scheduling",
      "Basic analytics dashboard",
      "Unlimited contacts",
      "Unlimited prospect uploads"
    ]
  },
  starter: {
    id: "starter" as const,
    name: "Starter",
    currency: "USD",
    interval: "month" as const,
    priceCents: 1900,
    yearlyPriceCents: 19000,
    features: [
      "2 inboxes",
      "250 emails/day",
      "Unlimited campaigns",
      "Everything in Lite",
      "Inbox warmup",
      "Inbox rotation",
      "A/B testing",
      "Spam-risk alerts",
      "CSV import/export",
      "Campaign templates",
      "Unlimited contacts"
    ]
  }
} as const;

export type BillingPlanId = keyof typeof BILLING_PLANS;

export type BillingPlan = (typeof BILLING_PLANS)[BillingPlanId];

/**
 * Validates and returns the billing plan for a given planId.
 * Throws a plain Error (to be caught by withApiErrorHandling) for unknown plan IDs.
 */
export function getBillingPlan(planId: string): BillingPlan {
  const plan = BILLING_PLANS[planId as BillingPlanId];
  if (!plan) {
    throw new Error(`Invalid billing plan: "${planId}"`);
  }
  return plan;
}

/**
 * Returns true if planId is a valid BILLING_PLANS key.
 */
export function isValidBillingPlanId(planId: string): planId is BillingPlanId {
  return planId in BILLING_PLANS;
}

/**
 * Returns true if planId is a paid plan (priceCents > 0).
 */
export function isPaidPlan(planId: string): boolean {
  if (!isValidBillingPlanId(planId)) return false;
  return BILLING_PLANS[planId].priceCents > 0;
}

/**
 * Formats the monthly price for display (e.g. priceCents: 1900 → "$19/month").
 */
export function formatMonthlyPrice(planId: BillingPlanId): string {
  const plan = BILLING_PLANS[planId];
  const dollars = plan.priceCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}/month`;
}

/**
 * Formats the yearly price for display (e.g. yearlyPriceCents: 19000 → "$190/year").
 */
export function formatYearlyPrice(planId: BillingPlanId): string {
  const plan = BILLING_PLANS[planId];
  const dollars = plan.yearlyPriceCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}/year`;
}
