import { z } from "zod";
import { attachProviderSubscription } from "@/lib/admin-data";
import { auditAdminAction, fail, ok, parseJsonBody, requireAdminForRoute } from "@/lib/admin-api";

const schema = z
  .object({
    localSubscriptionId: z.string().trim().min(1).optional(),
    userId: z.string().trim().min(1).optional(),
    accountId: z.string().trim().min(1).optional(),
    provider: z.literal("razorpay").default("razorpay"),
    providerSubscriptionId: z.string().trim().min(1),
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

  try {
    const result = await attachProviderSubscription({
      actorUserId: access.user.id,
      localSubscriptionId: parsed.data.localSubscriptionId,
      userId: parsed.data.userId ?? parsed.data.accountId,
      providerSubscriptionId: parsed.data.providerSubscriptionId
    });

    await auditAdminAction({
      request,
      actor: access.user,
      action: "billing.provider_subscription.attached",
      entityType: "billing_subscription",
      entityId: parsed.data.localSubscriptionId ?? parsed.data.userId ?? parsed.data.accountId ?? "unknown",
      metadata: {
        provider: parsed.data.provider,
        providerSubscriptionId: parsed.data.providerSubscriptionId,
        result
      }
    });

    return ok(result);
  } catch (error) {
    return fail("BILLING_ATTACH_FAILED", error instanceof Error ? error.message : "Unable to attach provider subscription", 400);
  }
}
