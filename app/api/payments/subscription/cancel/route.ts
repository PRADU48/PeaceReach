import { withApiErrorHandling } from "@/lib/error-core";
import { z } from "zod";
import { requireApiAccess } from "@/lib/api-access";
import { fail, ok } from "@/lib/api-response";
import { cancelProviderBackedSubscription } from "@/lib/billing/service";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordMetric } from "@/lib/telemetry";

const cancelSchema = z.object({
  cancelAtCycleEnd: z.boolean().optional().default(false)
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

    const body = cancelSchema.parse(await request.json().catch(() => ({})));
    const result = await cancelProviderBackedSubscription({
      userId: access.user.id,
      cancelAtCycleEnd: body.cancelAtCycleEnd
    });

    await recordMetric({
      category: "billing",
      name: "subscription.cancel.requested",
      tags: { userId: access.user.id, cancelAtCycleEnd: String(body.cancelAtCycleEnd) },
      request
    });

    return ok(result, { status: 202, headers: buildSecurityHeaders(request) });
  } catch (error) {
    return fail(
      "SUBSCRIPTION_CANCEL_FAILED",
      error instanceof Error ? error.message : "Failed to cancel subscription",
      { status: 400, headers: buildSecurityHeaders(request) }
    );
  }
};

export const POST = withApiErrorHandling(POSTHandler);
