import PLANS, { type Plan } from "@/lib/plans";
import { isPlanAccessibleInSaas } from "@/lib/plan-availability";

const PLAN_MAP = new Map(PLANS.map((plan) => [plan.id, plan]));

export type PlanUsageLimits = {
  dailyLimit: number;
  monthlyLimit: number;
  activeCampaignLimit: number | null;
  maxRecipientsPerCampaign: number;
  maxFollowUps: number;
  smtpInboxLimit: number;
  sendDelayRangeSeconds: { min: number; max: number };
};

export function getPlanById(planId?: string | null): Plan | null {
  const isBetaMode = process.env.BETA_MODE === "true";
  const actualPlanId = planId || (isBetaMode ? "starter" : null);
  if (!actualPlanId) return null;
  return PLAN_MAP.get(actualPlanId as Plan["id"]) || null;
}

export function hasActiveSubscription(subscriptionStatus?: string | null) {
  if (!subscriptionStatus) return false;
  return subscriptionStatus.trim().toUpperCase() === "ACTIVE";
}

export function isSubscriptionExpired(subscriptionExpiresAt?: Date | string | null, now = new Date()) {
  if (!subscriptionExpiresAt) {
    return false;
  }

  const expiresAt =
    subscriptionExpiresAt instanceof Date ? subscriptionExpiresAt : new Date(subscriptionExpiresAt);

  if (Number.isNaN(expiresAt.getTime())) {
    return true;
  }

  return expiresAt.getTime() <= now.getTime();
}

export async function hasAccessibleSubscription(
  planId?: string | null,
  subscriptionStatus?: string | null,
  subscriptionExpiresAt?: Date | string | null,
  userId?: string | null
): Promise<boolean> {
  const isBetaMode = process.env.BETA_MODE === "true";
  if (isBetaMode) {
    if (userId) {
      const { logger } = await import("@/lib/logger");
      logger.info("billing.beta_bypass", { userId });
    }
    return true;
  }

  if (process.env.NODE_ENV !== "production") {
    const { isPrivilegedDevEmail } = await import("@/lib/dev-access");
    if (userId) {
      try {
        const { getUserById } = await import("@/lib/local-store");
        const user = await getUserById(userId);
        if (user && isPrivilegedDevEmail(user.email)) {
          return true;
        }
      } catch {
        // Continue standard check
      }
    }
  }

  const hasPaid =
    hasActiveSubscription(subscriptionStatus) &&
    !isSubscriptionExpired(subscriptionExpiresAt) &&
    isPlanAccessibleInSaas(planId);

  if (hasPaid) {
    return true;
  }

  if (userId) {
    const { hasActiveFreeBetaAccess } = await import("@/lib/free-beta");
    if (await hasActiveFreeBetaAccess(userId)) {
      return true;
    }
  }

  return false;
}

export function getPlanUsageLimits(plan: Plan | null | undefined): PlanUsageLimits {
  if (!plan) {
    return {
      dailyLimit: 0,
      monthlyLimit: 0,
      activeCampaignLimit: 0,
      maxRecipientsPerCampaign: 0,
      maxFollowUps: 0,
      smtpInboxLimit: 0,
      sendDelayRangeSeconds: { min: 40, max: 50 }
    };
  }
  return {
    dailyLimit: plan.limits.emails_per_day,
    monthlyLimit: plan.limits.emails_per_day * 30,
    activeCampaignLimit: plan.limits.active_campaigns,
    maxRecipientsPerCampaign: plan.id === "lite" ? 1000 : plan.id === "starter" ? 5000 : 12000,
    maxFollowUps: plan.id === "lite" ? 2 : 4,
    smtpInboxLimit: plan.limits.inboxes,
    sendDelayRangeSeconds: { min: 40, max: 50 }
  };
}

export function planSupportsFeature(plan: Plan | null | undefined, feature: keyof Plan["capabilities"]) {
  if (!plan) return false;
  return Boolean(plan.capabilities[feature]);
}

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

export function getBillingCycleForAmount(
  plan: Plan,
  amountInSmallestUnit: number
): "monthly" | "yearly" {
  const monthlyAmount = Math.round(plan.price_monthly * 100);
  const yearlyAmount = Math.round(plan.price_yearly * 100);

  if (amountInSmallestUnit === yearlyAmount) {
    return "yearly";
  }

  return amountInSmallestUnit === monthlyAmount ? "monthly" : "monthly";
}

export function getSubscriptionExpiryDate(
  plan: Plan,
  amountInSmallestUnit: number,
  from = new Date()
) {
  const billingCycle = getBillingCycleForAmount(plan, amountInSmallestUnit);
  const subscriptionExpiresAt = new Date(from);

  subscriptionExpiresAt.setMonth(subscriptionExpiresAt.getMonth() + (billingCycle === "yearly" ? 12 : 1));

  return subscriptionExpiresAt;
}

export function getSubscriptionActivationBaseDate(
  currentExpiry?: Date | string | null,
  now = new Date()
) {
  if (!currentExpiry) {
    return now;
  }

  const expiresAt = currentExpiry instanceof Date ? currentExpiry : new Date(currentExpiry);
  if (Number.isNaN(expiresAt.getTime())) {
    return now;
  }

  return expiresAt.getTime() > now.getTime() ? expiresAt : now;
}


