import { z } from "zod";
import { auditAdminAction, ok, requireAdminForRoute, parseJsonBody, fail } from "@/lib/admin-api";
import { getRegistrationMode, getOperationalToggles, getSystemLoadSnapshot } from "@/lib/system-config";
import { updateSystemConfig } from "@/lib/admin-data";

const systemUpdateSchema = z
  .object({
    registrationMode: z.enum(["OPEN", "WAITLIST", "CLOSED"]).optional(),
    queueProcessingPaused: z.boolean().optional(),
    smtpSendsDisabled: z.boolean().optional(),
    reason: z.string().trim().max(300).optional(),
    confirmation: z.string().trim().optional()
  })
  .strict();

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  return ok({
    registrationMode: await getRegistrationMode(),
    ...(await getOperationalToggles()),
    load: await getSystemLoadSnapshot()
  });
}

export async function POST(request: Request) {
  const access = await requireAdminForRoute(request);
  if (!access.ok) return access.response;

  const parsed = await parseJsonBody(request, systemUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const dangerous =
    body.smtpSendsDisabled === true ||
    body.queueProcessingPaused === true ||
    body.registrationMode === "CLOSED" ||
    body.registrationMode === "WAITLIST";
  if (dangerous && body.confirmation !== "CONFIRM") {
    return fail("CONFIRMATION_REQUIRED", "Dangerous change requires confirmation=CONFIRM", 400);
  }

  try {
    const before = {
      registrationMode: await getRegistrationMode(),
      ...(await getOperationalToggles())
    };
    const updated = await updateSystemConfig(body);

    const changed: Array<{ action: string; after: unknown; before: unknown }> = [];
    if (body.registrationMode && body.registrationMode !== before.registrationMode) {
      changed.push({ action: "system.registration_mode.changed", before: before.registrationMode, after: body.registrationMode });
    }
    if (typeof body.queueProcessingPaused === "boolean" && body.queueProcessingPaused !== before.queueProcessingPaused) {
      changed.push({ action: "system.queue_processing_paused.changed", before: before.queueProcessingPaused, after: body.queueProcessingPaused });
    }
    if (typeof body.smtpSendsDisabled === "boolean" && body.smtpSendsDisabled !== before.smtpSendsDisabled) {
      changed.push({ action: "system.smtp_sends_disabled.changed", before: before.smtpSendsDisabled, after: body.smtpSendsDisabled });
    }

    for (const item of changed) {
      await auditAdminAction({
        request,
        actor: access.user,
        action: item.action,
        entityType: "system_config",
        entityId: "singleton",
        metadata: {
          before: item.before,
          after: item.after,
          reason: body.reason ?? null
        }
      });
    }

    return ok(updated);
  } catch (error) {
    return fail("SYSTEM_UPDATE_FAILED", error instanceof Error ? error.message : "Unable to update system config", 500);
  }
}
