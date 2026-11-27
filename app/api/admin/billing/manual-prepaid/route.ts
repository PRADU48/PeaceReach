import { z } from "zod";
import { markManualPrepaid } from "@/lib/admin-data";
import { auditAdminAction, fail, ok, parseJsonBody, requireAdminForRoute } from "@/lib/admin-api";

const schema = z
  .object({
    localSubscriptionId: z.string().trim().min(1).optional(),
    userId: z.string().trim().min(1).optional(),
    accountId: z.string().trim().min(1).optional(),
    entitlement: z.string().trim().min(1).max(120).optional(),
    manualEntitlementExpiresAt: z.string().datetime(),
    reason: z.string().trim().min(3).max(500),
    confirmation: z.literal("CONFIRM")
  })
  .strict()
  .refine((input) => Boolean(input.localSubscriptionId || input.userId || input.accountId), {
    message: "Provide localSubscriptionId, userId, or accountId"
  });

export async function POST(request: Request) {
  const access = await requireAdminForRoute(request);
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, schema);
  if (!parsed.ok) return parsed.response;

  const expiry = new Date(parsed.data.manualEntitlementExpiresAt);
  if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
    return fail("INVALID_EXPIRY", "manualEntitlementExpiresAt must be a valid future timestamp", 400);
  }

  try {
    const result = await markManualPrepaid({
      actorUserId: access.user.id,
      localSubscriptionId: parsed.data.localSubscriptionId,
      userId: parsed.data.userId ?? parsed.data.accountId,
      manualEntitlementExpiresAt: parsed.data.manualEntitlementExpiresAt
    });

    await auditAdminAction({
      request,
      actor: access.user,
      action: "billing.manual_prepaid.marked",
      entityType: "billing_subscription",
      entityId: parsed.data.localSubscriptionId ?? parsed.data.userId ?? parsed.data.accountId ?? "unknown",
      metadata: {
        reason: parsed.data.reason,
        entitlement: parsed.data.entitlement ?? null,
        manualEntitlementExpiresAt: parsed.data.manualEntitlementExpiresAt,
        result
      }
    });

    return ok(result);
  } catch (error) {
    return fail("MANUAL_PREPAID_FAILED", error instanceof Error ? error.message : "Unable to mark manual prepaid", 400);
  }
}
