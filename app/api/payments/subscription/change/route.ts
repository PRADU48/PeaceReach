import { withApiErrorHandling } from "@/lib/error-core";
import { ZodError, z } from "zod";
import { requireApiAccess } from "@/lib/api-access";
import { fail, ok } from "@/lib/api-response";
import { changeSubscriptionPlan } from "@/lib/billing/service";
import { getRequestId } from "@/lib/request-context";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordMetric } from "@/lib/telemetry";

import { LAUNCHED_PLANS, type PlanId } from "@/lib/plans";

const changePlanSchema = z.object({
  // Keep public plan changes aligned with the currently purchasable self-serve catalog.
  targetPlanId: z.enum(LAUNCHED_PLANS as [string, ...string[]]),
  billingCycle: z.enum(["monthly", "yearly"])
});

const POSTHandler = async function POST(request: Request) {
  try {
    const csrfResponse = enforceCsrfProtection(request, { responseType: "fail" });
    if (csrfResponse) {
      return csrfResponse;
    }

    const access = await requireApiAccess({
      request,
      requireLegal: true
    });
    if (!access.ok) {
      return access.response;
    }

    const body = changePlanSchema.parse(await request.json());
    const change = await changeSubscriptionPlan({
      userId: access.user.id,
      targetPlanId: body.targetPlanId as PlanId,
      billingCycle: body.billingCycle,
      requestId: getRequestId(request)
    });
    await recordMetric({
      category: "billing",
      name: "subscription.change.requested",
      tags: { userId: access.user.id, targetPlanId: body.targetPlanId, billingCycle: body.billingCycle },
      request
    });

    return ok(change, { status: 202, headers: buildSecurityHeaders(request) });
  } catch (error) {
    const isValidationError = error instanceof ZodError;
    const message = error instanceof Error ? error.message : "Failed to change subscription";
    const isSupportRequired = message.includes("temporarily disabled for paid beta safety");
    const isLegacy = message.includes("legacy/local-only");
    return fail(
      isValidationError
        ? "INVALID_SUBSCRIPTION_CHANGE_REQUEST"
        : isSupportRequired
          ? "SUBSCRIPTION_CHANGE_SUPPORT_REQUIRED"
          : isLegacy
            ? "LEGACY_SUBSCRIPTION_CHANGE_REJECTED"
            : "SUBSCRIPTION_CHANGE_FAILED",
      message,
      { status: isValidationError ? 400 : isSupportRequired || isLegacy ? 409 : 500, headers: buildSecurityHeaders(request) }
    );
  }
}

export const POST = withApiErrorHandling(POSTHandler);
