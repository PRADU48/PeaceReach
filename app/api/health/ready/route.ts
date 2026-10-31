import { withApiErrorHandling } from "@/lib/error-core";
import { fail, ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { buildSecurityHeaders } from "@/lib/security";
import { getStartupReadinessSnapshot } from "@/lib/system-readiness";
import { enforceRouteRateLimit } from "@/lib/request-guards";
import { getSystemLoadSnapshot } from "@/lib/system-config";
import { getDatabaseHealth } from "@/lib/persistence";
import { runDatabaseStartupProbeForReadiness } from "@/lib/db";

const GETHandler = async function GET(request: Request) {
  const startedAt = Date.now();
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "health-ready",
    limit: 30,
    windowMs: 60 * 1000,
    message: "Too many readiness checks. Try again later."
  });
  if (rateLimitedResponse) {
    await recordApiRouteMetric({ request, route: "/api/health/ready", startedAt, status: rateLimitedResponse.status });
    return rateLimitedResponse;
  }

  await runDatabaseStartupProbeForReadiness();
  const databaseHealth = await getDatabaseHealth();
  const snapshot = await getSystemLoadSnapshot(databaseHealth);
  const readiness = await getStartupReadinessSnapshot({ databaseHealth, loadSnapshot: snapshot });

  if (!readiness.ok) {
    const response = fail("NOT_READY", "One or more critical subsystems are unavailable", {
      status: 503,
      details: { readiness, snapshot },
      headers: buildSecurityHeaders(request)
    });
    await recordApiRouteMetric({ request, route: "/api/health/ready", startedAt, status: response.status });
    return response;
  }

  const response = ok(
    {
      status: "ready",
      readiness,
      snapshot
    },
    { headers: buildSecurityHeaders(request) }
  );
  await recordApiRouteMetric({ request, route: "/api/health/ready", startedAt, status: response.status });
  return response;
}

export const GET = withApiErrorHandling(GETHandler);
