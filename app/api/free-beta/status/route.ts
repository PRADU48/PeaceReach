import { getCurrentUser } from "@/lib/auth";
import { getFreeBetaAccessForUser, getFreeBetaCapacity, isFreeBetaEnabled } from "@/lib/free-beta";
import { ok, fail } from "@/lib/api-response";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return fail("UNAUTHORIZED", "Authentication required.", { status: 401, request });
  }

  const enabled = isFreeBetaEnabled();
  const record = await getFreeBetaAccessForUser(user.id);
  const capacity = await getFreeBetaCapacity();

  return ok({
    enabled,
    record,
    capacity
  }, { request });
}
