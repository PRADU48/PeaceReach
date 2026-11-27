import { z } from "zod";
import { auditAdminAction, fail, ok, parseJsonBody, requireAdminForRoute } from "@/lib/admin-api";
import { runBillingReconcile } from "@/lib/admin-data";

const reconcileSchema = z.object({ limit: z.number().int().positive().max(500).optional() }).strict();

export async function POST(request: Request) {
  const access = await requireAdminForRoute(request);
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, reconcileSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await runBillingReconcile(parsed.data.limit ?? 50);

    await auditAdminAction({
      request,
      actor: access.user,
      action: "billing.reconciliation.triggered",
      entityType: "billing",
      entityId: "reconciliation",
      metadata: result as Record<string, unknown>
    });

    return ok(result);
  } catch (error) {
    await auditAdminAction({
      request,
      actor: access.user,
      action: "billing.reconciliation.triggered",
      entityType: "billing",
      entityId: "reconciliation",
      metadata: { error: error instanceof Error ? error.message : "Unknown error" }
    });
    return fail("BILLING_RECONCILE_FAILED", error instanceof Error ? error.message : "Unable to reconcile billing", 500);
  }
}
