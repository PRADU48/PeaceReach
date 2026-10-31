import { withApiErrorHandling } from "@/lib/error-core";
import { pool } from "@/lib/db";
import { requireApiAccess } from "@/lib/api-access";
import { fail, ok } from "@/lib/api-response";
import PLANS from "@/lib/plans";
import { isPlanAccessibleInSaas } from "@/lib/plan-availability";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

function hasAuthCookie(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return false;
  }

  return (
    cookieHeader.includes("pacereach_session_v2=") ||
    cookieHeader.includes("pacereach_token=") ||
    cookieHeader.includes("pacereach_session=")
  );
}

const GETHandler = async function GET(request: Request) {
  try {
    if (!hasAuthCookie(request)) {
      return fail("UNAUTHORIZED", "Authentication required", { status: 401 });
    }

    const access = await requireApiAccess({
      request,
      requireLegal: true
    });
    if (!access.ok) {
      return access.response;
    }

    if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
      const userPlanId = access.user.currentPlanId;
      const effectivePlan = userPlanId ? (PLANS.find((entry) => entry.id === userPlanId) ?? null) : null;
      return ok({
        plan: effectivePlan
          ? {
              plan: effectivePlan,
              source: "dev_local" as const,
              since: new Date()
            }
          : null,
        subscription: {
          providerSubscriptionId: null,
          status: access.user.subscriptionStatus || "INACTIVE",
          billingCycle: "monthly",
          currentPeriodEnd: access.user.subscriptionExpiresAt ?? null,
          renewsAt: null,
          cancelAtPeriodEnd: false,
          pastDueSince: null,
          nextRetryAt: null
        }
      });
    }

    const subscriptionResult = await pool.query(
      `WITH latest_active AS (
         SELECT "currentPlanId", "updatedAt"
         FROM "BillingSubscription"
         WHERE "userId" = $1
           AND status IN ('ACTIVE', 'TRIALING', 'PAST_DUE')
         ORDER BY "updatedAt" DESC
         LIMIT 1
       ),
       latest_any AS (
         SELECT
           "providerSubscriptionId",
           status,
           "billingCycle",
           "currentPeriodEnd",
           "renewsAt",
           "cancelAtPeriodEnd",
           "pastDueSince",
           "nextRetryAt"
         FROM "BillingSubscription"
         WHERE "userId" = $1
         ORDER BY "updatedAt" DESC
         LIMIT 1
       )
       SELECT
        active."currentPlanId",
        active."updatedAt" as "activeUpdatedAt",
        "providerSubscriptionId",
        latest.status,
        "billingCycle",
        "currentPeriodEnd",
        "renewsAt",
        "cancelAtPeriodEnd",
        "pastDueSince",
        "nextRetryAt"
      FROM latest_any latest
      LEFT JOIN latest_active active ON true`,
      [access.user.id]
    );

    const row = subscriptionResult.rows[0] ?? null;
    const currentPlanId = typeof row?.currentPlanId === "string" ? row.currentPlanId : null;
    const effectivePlan = currentPlanId && isPlanAccessibleInSaas(currentPlanId)
      ? (PLANS.find((entry) => entry.id === currentPlanId) ?? undefined)
      : undefined;

    return ok({
      plan: {
        plan: effectivePlan,
        ...(effectivePlan && row?.activeUpdatedAt ? { source: "payment" as const, since: new Date(row.activeUpdatedAt as string) } : {})
      },
      subscription: row ? {
        providerSubscriptionId: row.providerSubscriptionId ?? null,
        status: row.status,
        billingCycle: row.billingCycle,
        currentPeriodEnd: row.currentPeriodEnd,
        renewsAt: row.renewsAt,
        cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        pastDueSince: row.pastDueSince,
        nextRetryAt: row.nextRetryAt
      } : null
    });
  } catch (error) {
    return fail("PLAN_LOOKUP_FAILED", error instanceof Error ? error.message : "Failed to get plan", {
      status: 500
    });
  }
}

export const GET = withApiErrorHandling(GETHandler);
