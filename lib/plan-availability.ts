import PLANS, { type Plan, type PlanId } from "@/lib/plans";

export const PLAN_AVAILABILITY = {
  lite: { checkoutEnabled: true, status: "available" },
  starter: { checkoutEnabled: true, status: "available" },
} as const;

export const SELF_SERVE_PLAN_IDS = Object.keys(PLAN_AVAILABILITY).filter(
  (id) => PLAN_AVAILABILITY[id as keyof typeof PLAN_AVAILABILITY].status === "available"
) as PlanId[];

export function isSelfServePlanId(planId?: string | null): planId is PlanId {
  return SELF_SERVE_PLAN_IDS.includes(planId as PlanId);
}

export function isPlanAccessibleInSaas(planId?: string | null) {
  return isSelfServePlanId(planId);
}

export function isPlanPurchasable(planId?: string | null) {
  return isSelfServePlanId(planId);
}

export function getSelfServePlans(): Plan[] {
  return PLANS.filter((plan) => SELF_SERVE_PLAN_IDS.includes(plan.id));
}
