import { z } from "zod";
import { auditAdminAction, fail, ok, parseJsonBody, requireAdminForRoute } from "@/lib/admin-api";
import { runQueueRecovery } from "@/lib/admin-data";

const recoverSchema = z.object({ confirmation: z.literal("CONFIRM") }).strict();

export async function POST(request: Request) {
  const access = await requireAdminForRoute(request);
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, recoverSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await runQueueRecovery();

    await auditAdminAction({
      request,
      actor: access.user,
      action: "queue.recovery.triggered",
      entityType: "queue",
      entityId: "email_jobs",
      metadata: { result }
    });

    return ok(result);
  } catch (error) {
    await auditAdminAction({
      request,
      actor: access.user,
      action: "queue.recovery.triggered",
      entityType: "queue",
      entityId: "email_jobs",
      metadata: { error: error instanceof Error ? error.message : "Unknown error" }
    });
    return fail("QUEUE_RECOVERY_FAILED", error instanceof Error ? error.message : "Queue recovery failed", 500);
  }
}
