import { z } from "zod";
import { applyComplianceAction } from "@/lib/admin-data";
import { auditAdminAction, fail, ok, parseJsonBody, requireAdminForRoute } from "@/lib/admin-api";

const actionSchema = z
  .object({
    userId: z.string().trim().min(1),
    action: z.enum(["unlock", "review", "clear_restriction"]),
    reason: z.string().trim().max(500).optional(),
    confirmation: z.literal("CONFIRM")
  })
  .strict();

const actionToAudit: Record<string, string> = {
  unlock: "compliance.user.unlocked",
  review: "compliance.restriction.reviewed",
  clear_restriction: "compliance.restriction.cleared"
};

export async function POST(request: Request) {
  const access = await requireAdminForRoute(request);
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, actionSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await applyComplianceAction(parsed.data);
    const auditAction = actionToAudit[parsed.data.action];
    if (!auditAction) {
      return fail("VALIDATION_ERROR", "Unsupported compliance action", 400);
    }
    await auditAdminAction({
      request,
      actor: access.user,
      action: auditAction,
      entityType: "compliance_profile",
      entityId: parsed.data.userId,
      targetUserId: parsed.data.userId,
      metadata: {
        reason: parsed.data.reason ?? null,
        action: parsed.data.action
      }
    });
    return ok(result);
  } catch (error) {
    return fail("COMPLIANCE_ACTION_FAILED", error instanceof Error ? error.message : "Unable to apply compliance action", 400);
  }
}
