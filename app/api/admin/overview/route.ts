import { getOverviewData } from "@/lib/admin-data";
import { ok, requireAdminForRoute, fail } from "@/lib/admin-api";

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  try {
    return ok(await getOverviewData());
  } catch (error) {
    return fail("ADMIN_OVERVIEW_FAILED", error instanceof Error ? error.message : "Unable to load overview", 500);
  }
}
