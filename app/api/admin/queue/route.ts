import { getQueueSummary } from "@/lib/admin-data";
import { fail, ok, requireAdminForRoute } from "@/lib/admin-api";

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  try {
    const data = await getQueueSummary();
    return ok({
      ...data,
      chartMetrics: {
        labels: ["due", "claimed", "failed", "recovered", "stuck", "processing"],
        values: [data.counts.due, data.counts.claimed, data.counts.failed, data.counts.recovered, data.counts.stuck, data.counts.processing]
      }
    });
  } catch (error) {
    return fail("QUEUE_SUMMARY_FAILED", error instanceof Error ? error.message : "Unable to load queue summary", 500);
  }
}
