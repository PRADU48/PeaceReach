import { randomUUID } from "crypto";

const VALID_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['ACTIVE', 'FAILED', 'CANCELLED'],
  ACTIVE: ['PAST_DUE', 'CANCELLED'],
  PAST_DUE: ['ACTIVE', 'EXPIRED', 'CANCELLED'],
  EXPIRED: [],
  CANCELLED: []
};

export async function applySubscriptionTransition(
  client: any,
  subscriptionId: string,
  currentStatus: string,
  targetStatus: string,
  reason?: string,
  actorId?: string
) {
  if (currentStatus === targetStatus) return;

  if (!VALID_TRANSITIONS[currentStatus]?.includes(targetStatus)) {
    throw new Error(`Invalid transition from ${currentStatus} to ${targetStatus}`);
  }

  const res = await client.query(`
    UPDATE "BillingSubscription"
    SET status = $1, "updatedAt" = NOW()
    WHERE id = $2 AND status = $3
    RETURNING id
  `, [targetStatus, subscriptionId, currentStatus]);

  if (!res.rows || res.rows.length === 0) {
    throw new Error(`State machine bypass or concurrent update detected. Expected ${currentStatus} but it was changed.`);
  }

  await client.query(`
    INSERT INTO "SubscriptionTransitionLog" (id, "subscriptionId", "previousStatus", "targetStatus", reason, "actorId", "createdAt")
    VALUES ($1, $2, $3, $4, $5, $6, NOW())
  `, [randomUUID(), subscriptionId, currentStatus, targetStatus, reason || null, actorId || null]);
}
