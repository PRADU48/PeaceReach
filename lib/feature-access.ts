import type { Plan } from "@/lib/plans";

export const FEATURE_METADATA = {
  warmup: {
    title: "Warmup planner",
    description: "Build gradual daily send ramps and readiness checks before increasing volume."
  },
  abTesting: {
    title: "A/B experiments",
    description: "Create subject and message experiments to compare outbound angles."
  },
  inboxRotation: {
    title: "Inbox rotation",
    description: "Distribute daily volume across senders instead of stressing one inbox."
  },
  teamWorkspace: {
    title: "Team workspace",
    description: "Share one outbound setup with seat planning and role visibility."
  },
  advancedAutomation: {
    title: "Automation rules",
    description: "Define operational rules for pause, route, and notify actions."
  },
  apiAccess: {
    title: "API and webhooks",
    description: "Generate tokens and connect external systems to outbound events."
  },
  whiteLabelReports: {
    title: "White-label reports",
    description: "Package results for clients or stakeholders with brand-specific summaries."
  },
  deliverabilityAudit: {
    title: "Deliverability audit",
    description: "Review risk, bounce trend, inbox readiness, and operational recommendations."
  }
} as const;

export type FeatureKey = keyof typeof FEATURE_METADATA;

export function getMissingPlanFeatures(plan: Plan) {
  return (Object.keys(FEATURE_METADATA) as FeatureKey[]).filter((feature) => !plan.capabilities[feature]);
}
