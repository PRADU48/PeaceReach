// Subscription Plans: Plan management and pricing logic

import PLANS, { type Plan } from "./plans";
import { isPlanAccessibleInSaas } from "./plan-availability";
import { pool } from "./db";

export type EffectivePlan = {
  plan?: Plan | undefined;
  source?: "payment" | "manual" | undefined;
  since?: Date | null | undefined;
};

/**
 * Get the user's effective plan based on latest successful payment.
 * Falls back to undefined if no payment found.
 */
export async function getEffectivePlanForUser(userId: string): Promise<EffectivePlan> {
  const subscriptionResult = await pool.query<{
    currentPlanId: string;
    updatedAt: string;
  }>(
    `SELECT "currentPlanId", "updatedAt"
      FROM "BillingSubscription"
      WHERE "userId" = $1
        AND status IN ('ACTIVE', 'TRIALING', 'PAST_DUE')
      ORDER BY "updatedAt" DESC
      LIMIT 1`,
    [userId]
  );

  const activeSubscription = subscriptionResult.rows[0];
  if (!activeSubscription?.currentPlanId || !isPlanAccessibleInSaas(activeSubscription.currentPlanId)) {
    return { plan: undefined };
  }

  const plan = PLANS.find((entry) => entry.id === activeSubscription.currentPlanId) as Plan | undefined;
  return {
    plan,
    source: "payment",
    since: new Date(activeSubscription.updatedAt)
  };
}

export default getEffectivePlanForUser;
