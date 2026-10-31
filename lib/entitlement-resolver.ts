import { getUserById } from "@/lib/local-store";
import { hasActiveSubscription, isSubscriptionExpired } from "@/lib/plan-limits";
import { isPlanAccessibleInSaas } from "@/lib/plan-availability";
import { getFreeBetaAccessForUser, isFreeBetaEnabled } from "@/lib/free-beta";
import type { PlanId } from "@/lib/plans";

export type EntitlementResult = {
  hasAccess: boolean;
  planId: PlanId | null;
  source: "paid" | "free_beta" | null;
  expiresAt: Date | null;
};

/**
 * Central entitlement resolver.
 * Internally checks:
 * 1. Active paid subscription first
 * 2. Active free beta access second
 */
export async function resolveEntitlement(userId: string | null | undefined): Promise<EntitlementResult> {
  if (!userId) {
    return { hasAccess: false, planId: null, source: null, expiresAt: null };
  }

  const isBetaMode = process.env.BETA_MODE === "true";
  if (isBetaMode) {
    const { logger } = await import("@/lib/logger");
    logger.info("billing.beta_bypass", { userId });
    const user = await getUserById(userId);
    return {
      hasAccess: true,
      planId: (user?.currentPlanId as PlanId) || "starter",
      source: "paid",
      expiresAt: null
    };
  }

  // 1. Check active paid subscription first
  const user = await getUserById(userId);
  if (user) {
    if (process.env.NODE_ENV !== "production") {
      const { isPrivilegedDevEmail } = await import("@/lib/dev-access");
      if (isPrivilegedDevEmail(user.email)) {
        return {
          hasAccess: true,
          planId: (user.currentPlanId as PlanId) || "starter",
          source: "paid",
          expiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : new Date("2099-12-31T00:00:00.000Z")
        };
      }
    }

    const hasPaid =
      hasActiveSubscription(user.subscriptionStatus) &&
      !isSubscriptionExpired(user.subscriptionExpiresAt) &&
      isPlanAccessibleInSaas(user.currentPlanId);

    if (hasPaid) {
      return {
        hasAccess: true,
        planId: user.currentPlanId as PlanId,
        source: "paid",
        expiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
      };
    }
  }

  // 2. Check active free beta access second
  if (isFreeBetaEnabled()) {
    const betaRecord = await getFreeBetaAccessForUser(userId);
    if (
      betaRecord &&
      betaRecord.source === "free_beta_6_months" &&
      betaRecord.status === "accepted" &&
      !betaRecord.revoked_at
    ) {
      const expiresAt = betaRecord.expires_at ? new Date(betaRecord.expires_at) : null;
      const isExpired = expiresAt ? expiresAt <= new Date() : false;
      if (!isExpired) {
        return {
          hasAccess: true,
          planId: "lite",
          source: "free_beta",
          expiresAt,
        };
      }
    }
  }

  return { hasAccess: false, planId: null, source: null, expiresAt: null };
}

/**
 * Async version of hasAccessibleSubscription that uses the central resolver.
 */
export async function hasAccessibleSubscription(userId: string | null | undefined): Promise<boolean> {
  const result = await resolveEntitlement(userId);
  return result.hasAccess;
}

