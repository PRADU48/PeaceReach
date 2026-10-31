import { resolveEntitlement } from "./entitlement-resolver";
import { FeatureKey } from "@/lib/feature-access";
import { getPlanById, planSupportsFeature, getPlanUsageLimits } from "@/lib/plan-limits";
import { dbClient } from "@/lib/drizzle-client";
import { isFreeBetaEnabled } from "./free-beta";

export async function checkFeatureEntitlement(userId: string, feature: FeatureKey): Promise<boolean> {
  const entitlement = await resolveEntitlement(userId);
  if (!entitlement.hasAccess) return false;

  const plan = getPlanById(entitlement.planId);
  return planSupportsFeature(plan, feature);
}

export async function checkQuotaAndIncrement(
  userId: string, 
  quotaType: "emails_per_day" | "inboxes" | "active_campaigns"
): Promise<{ allowed: boolean; limit: number; current: number }> {
  // Uses an atomic lock to check and increment usage in a transaction
  return await dbClient.$transaction(async (client: any) => {
    // 1. Get User Plan (check paid first)
    const userRes = await client.query(`SELECT "currentPlanId", "subscriptionStatus", "subscriptionExpiresAt" FROM "User" WHERE id = $1`, [userId]);
    const user = userRes.rows[0];
    
    let hasAccess = false;
    let planId: string | null = null;
    let isFreeBeta = false;

    if (user) {
      const { hasActiveSubscription, isSubscriptionExpired } = await import("./plan-limits");
      const { isPlanAccessibleInSaas } = await import("./plan-availability");
      
      const hasPaid =
        hasActiveSubscription(user.subscriptionStatus) &&
        !isSubscriptionExpired(user.subscriptionExpiresAt) &&
        isPlanAccessibleInSaas(user.currentPlanId);
      
      if (hasPaid) {
        hasAccess = true;
        planId = user.currentPlanId;
      }
    }

    // 2. Check active free beta access second
    if (!hasAccess && isFreeBetaEnabled()) {
      const betaRes = await client.query(
        `SELECT granted_plan, expires_at, revoked_at, status, source FROM beta_access 
         WHERE user_id = text_to_uuid($1) AND source = 'free_beta_6_months' LIMIT 1`,
        [userId]
      );
      const betaRecord = betaRes.rows[0];
      if (
        betaRecord &&
        betaRecord.status === "accepted" &&
        !betaRecord.revoked_at
      ) {
        const expiresAt = betaRecord.expires_at ? new Date(betaRecord.expires_at) : null;
        const isExpired = expiresAt ? expiresAt <= new Date() : false;
        if (!isExpired) {
          hasAccess = true;
          planId = "lite";
          isFreeBeta = true;
        }
      }
    }

    if (!hasAccess || !planId) {
      return { allowed: false, limit: 0, current: 0 };
    }

    const plan = getPlanById(planId);
    const limits = getPlanUsageLimits(plan);
    
    let limit = 0;
    let _queryType = "";
    
    if (quotaType === "emails_per_day") {
      if (isFreeBeta) {
        const { getFreeBetaDailySendCap } = await import("./free-beta");
        limit = getFreeBetaDailySendCap(planId as "lite" | "starter");
      } else {
        limit = limits.dailyLimit;
      }
      _queryType = "daily_emails";
    } else if (quotaType === "inboxes") {
      limit = limits.smtpInboxLimit;
      _queryType = "inboxes";
    } else if (quotaType === "active_campaigns") {
      limit = limits.activeCampaignLimit || 999999;
      _queryType = "active_campaigns";
    }

    // 2. We use 'UsageEvent' or a simple counter table. 
    // Wait, the prompt says "atomic quota updates". Let's create a UserQuota table or use existing.
    // If not exists, we check current actuals.
    
    let current = 0;
    if (quotaType === "inboxes") {
      const res = await client.query(`SELECT COUNT(*) as count FROM "SmtpAccount" WHERE "userId" = $1`, [userId]);
      current = parseInt(res.rows[0].count);
      if (current >= limit) return { allowed: false, limit, current };
      return { allowed: true, limit, current };
    } 
    
    if (quotaType === "active_campaigns") {
      const res = await client.query(`SELECT COUNT(*) as count FROM "Campaign" WHERE "userId" = $1 AND status = 'ACTIVE'`, [userId]);
      current = parseInt(res.rows[0].count);
      if (current >= limit) return { allowed: false, limit, current };
      return { allowed: true, limit, current };
    }
    
    if (quotaType === "emails_per_day") {
      // Using an atomic usage counter per day
      const today = new Date().toISOString().split('T')[0];
      const counterId = `${userId}_${today}`;
      
      // Need a table for this, or just use EmailLog. Using EmailLog is not atomic for increments before sending.
      // So we use a generic lock on a DailyUsage table. If we don't have it, we'll create it via raw sql.
      await client.query(`
        CREATE TABLE IF NOT EXISTS "DailyUsage" (
          id text PRIMARY KEY,
          "userId" text NOT NULL,
          date date NOT NULL,
          count integer NOT NULL DEFAULT 0,
          UNIQUE("userId", date)
        )
      `);
      
      const usageRes = await client.query(`
        INSERT INTO "DailyUsage" ("id", "userId", "date", "count")
        VALUES ($1, $2, $3, 1)
        ON CONFLICT ("userId", "date") 
        DO UPDATE SET count = "DailyUsage".count + 1
        RETURNING count
      `, [counterId, userId, today]);
      
      current = usageRes.rows[0].count;
      if (current > limit) {
        // Rollback the increment if we exceeded
        await client.query(`
          UPDATE "DailyUsage" SET count = count - 1 WHERE id = $1
        `, [counterId]);
        return { allowed: false, limit, current: current - 1 };
      }
      return { allowed: true, limit, current };
    }

    return { allowed: false, limit: 0, current: 0 };
  });
}
