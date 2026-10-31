import { getCronSummary } from "@/lib/admin-data";
import { fail, ok, requireAdminForRoute } from "@/lib/admin-api";

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  try {
    const cron = await getCronSummary();
    return ok({
      cron,
      chartMetrics: {
        labels: cron.map((item) => item.name),
        durations: cron.map((item) => Number(item.durationMs ?? 0)),
        statuses: cron.map((item) => item.status)
      }
    });
  } catch (error) {
    return fail("CRON_SUMMARY_FAILED", error instanceof Error ? error.message : "Unable to load cron summary", 500);
  }
}
