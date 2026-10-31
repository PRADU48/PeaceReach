export type PlanId = "lite" | "starter";

export type Plan = {
  id: PlanId;
  name: string;
  price_monthly: number;
  price_yearly: number;
  tagline: string;
  badges?: string[] | undefined;
  limits: {
    inboxes: number;
    emails_per_day: number;
    active_campaigns: number | null;
    contacts: number | null;
    prospect_uploads: number | null;
  };
  features: string[];
  restrictions: string[];
  capabilities: {
    warmup: boolean;
    abTesting: boolean;
    inboxRotation: boolean;
    teamWorkspace: boolean;
    advancedAutomation: boolean;
    customTrackingDomain: boolean;
    apiAccess: boolean;
    whiteLabelReports: boolean;
    deliverabilityAudit: boolean;
  };
};

export const LAUNCHED_PLANS: PlanId[] = ["lite", "starter"];

export function isPlanLaunched(planId: string): planId is PlanId {
  return LAUNCHED_PLANS.includes(planId as PlanId);
}

export function assertPlanLaunched(planId: string): asserts planId is PlanId {
  if (!isPlanLaunched(planId)) {
    throw new Error(`Plan ${planId} is not currently available for purchase.`);
  }
}

export const PLANS: Plan[] = [
  {
    id: "lite",
    name: "Lite",
    price_monthly: 9,
    price_yearly: 90,
    tagline: "For solo senders getting started",
    limits: {
      inboxes: 1,
      emails_per_day: 50,
      active_campaigns: 1,
      contacts: null,
      prospect_uploads: null
    },
    features: [
      "Cold email sequences",
      "Automated follow-ups",
      "Basic personalization",
      "Email scheduling",
      "Basic analytics dashboard",
      "Unlimited contacts",
      "Unlimited prospect uploads"
    ],
    restrictions: [
      "No A/B testing",
      "No warmup",
      "No team access",
      "No advanced automation"
    ],
    capabilities: {
      warmup: false,
      abTesting: false,
      inboxRotation: false,
      teamWorkspace: false,
      advancedAutomation: false,
      customTrackingDomain: false,
      apiAccess: false,
      whiteLabelReports: false,
      deliverabilityAudit: false
    }
  },
  {
    id: "starter",
    name: "Starter",
    price_monthly: 19,
    price_yearly: 190,
    tagline: "Best for founders and small teams",
    badges: ["Warmup Included", "2 Inboxes"],
    limits: {
      inboxes: 2,
      emails_per_day: 250,
      active_campaigns: null,
      contacts: null,
      prospect_uploads: null
    },
    features: [
      "Everything in Lite",
      "Inbox warmup",
      "Inbox rotation",
      "A/B testing",
      "Spam-risk alerts",
      "CSV import/export",
      "Campaign templates",
      "Unlimited campaigns",
      "Unlimited contacts"
    ],
    restrictions: [],
    capabilities: {
      warmup: true,
      abTesting: true,
      inboxRotation: true,
      teamWorkspace: true,
      advancedAutomation: true,
      customTrackingDomain: true,
      apiAccess: true,
      whiteLabelReports: true,
      deliverabilityAudit: true
    }
  }
];

export function formatPlanPrice(plan: Plan, billingCycle: "monthly" | "yearly") {
  if (billingCycle === "yearly") {
    return {
      display: `$${Math.round(plan.price_yearly / 12)}`,
      billed: `$${plan.price_yearly}/year`
    };
  }

  return {
    display: `$${plan.price_monthly}`,
    billed: `$${plan.price_monthly}/month`
  };
}

export default PLANS;
