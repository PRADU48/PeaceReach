import { z } from "zod";
import { fail, ok, requireAdminForRoute } from "@/lib/admin-api";
import { searchComplianceUser } from "@/lib/admin-data";

const querySchema = z.object({ query: z.string().trim().min(1).max(200) });

export async function GET(request: Request) {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ query: url.searchParams.get("query") ?? "" });
  if (!parsed.success) {
    return fail("VALIDATION_ERROR", "query is required", 400);
  }

  try {
    return ok(await searchComplianceUser(parsed.data.query));
  } catch (error) {
    return fail("COMPLIANCE_SEARCH_FAILED", error instanceof Error ? error.message : "Unable to search compliance users", 500);
  }
}
