import { getCurrentUser } from "@/lib/auth";
import { enforceCsrfProtection } from "@/lib/security";
import { isFreeBetaEnabled, requestFreeBetaAccess } from "@/lib/free-beta";
import { ok, fail } from "@/lib/api-response";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  const csrfError = enforceCsrfProtection(request, { responseType: "fail" });
  if (csrfError) {
    return csrfError;
  }

  const user = await getCurrentUser();
  if (!user) {
    return fail("UNAUTHORIZED", "Authentication required.", { status: 401, request });
  }

  if (!isFreeBetaEnabled()) {
    return fail("FREE_BETA_DISABLED", "Free Beta mode is not currently enabled.", { status: 400, request });
  }

  try {
    const result = await requestFreeBetaAccess({
      userId: user.id,
      workspaceId: user.id,
      email: user.email,
    });

    if (result.status === "accepted") {
      return ok({
        status: result.status,
        plan_type: result.plan_type,
        seat_type: result.seat_type,
        already_exists: result.already_exists
      }, { request });
    } else {
      return fail("BETA_FULL", "Free Beta is currently full. You have been placed on the waitlist.", {
        status: 429,
        details: { status: result.status },
        request
      });
    }
  } catch (error) {
    logger.error("free_beta.activation_failed", { userId: user.id, error });
    return fail("INTERNAL_ERROR", "Failed to activate Free Beta.", { status: 500, request });
  }
}
