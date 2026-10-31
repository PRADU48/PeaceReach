import { getPlanById, getSubscriptionExpiryDate } from "@/lib/plan-limits";
import { isPlanPurchasable } from "@/lib/plan-availability";

export type EntitlementPayment = {
  planId: string | null;
  amount: number;
  createdAt: Date | string;
  status: string;
};

export type DerivedSubscriptionEntitlement = {
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: Date | null;
};

export function deriveSubscriptionEntitlement(
  payments: EntitlementPayment[],
  now = new Date()
): DerivedSubscriptionEntitlement {
  const capturedPlanPayments = payments
    .filter(
      (payment) =>
        payment.status === "CAPTURED" &&
        payment.planId &&
        isPlanPurchasable(payment.planId)
    )
    .map((payment) => ({
      ...payment,
      createdAt:
        payment.createdAt instanceof Date
          ? payment.createdAt
          : new Date(payment.createdAt)
    }))
    .filter((payment) => !Number.isNaN(payment.createdAt.getTime()))
    .sort(
      (left, right) => left.createdAt.getTime() - right.createdAt.getTime()
    );

  if (capturedPlanPayments.length === 0) {
    return {
      currentPlanId: null,
      subscriptionStatus: null,
      subscriptionExpiresAt: null
    };
  }

  let currentPlanId: string | null = null;
  let subscriptionExpiresAt: Date | null = null;

  for (const payment of capturedPlanPayments) {
    const planId = payment.planId;
    if (!planId) {
      continue;
    }

    const baseDate =
      subscriptionExpiresAt &&
      subscriptionExpiresAt.getTime() > payment.createdAt.getTime()
        ? subscriptionExpiresAt
        : payment.createdAt;

    subscriptionExpiresAt = getSubscriptionExpiryDate(
      getPlanById(planId)!,
      payment.amount,
      baseDate
    );
    currentPlanId = planId;
  }

  if (!subscriptionExpiresAt) {
    return {
      currentPlanId: null,
      subscriptionStatus: null,
      subscriptionExpiresAt: null
    };
  }

  return {
    currentPlanId,
    subscriptionStatus:
      subscriptionExpiresAt.getTime() > now.getTime() ? "ACTIVE" : null,
    subscriptionExpiresAt
  };
}
