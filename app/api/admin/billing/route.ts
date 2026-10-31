import { getBillingSummary } from "@/lib/admin-data";
import { fail, ok, requireAdminForRoute } from "@/lib/admin-api";

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  try {
    return ok(await getBillingSummary());
  } catch (error) {
    return fail("BILLING_SUMMARY_FAILED", error instanceof Error ? error.message : "Unable to load billing summary", 500);
  }
}
