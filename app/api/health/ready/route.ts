import { withApiErrorHandling } from "@/lib/error-core";
import { fail, ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { buildSecurityHeaders, timingSafeStringEqual } from "@/lib/security";
import { getStartupReadinessSnapshot } from "@/lib/system-readiness";
import { enforceRouteRateLimit } from "@/lib/request-guards";
import { getSystemLoadSnapshot } from "@/lib/system-config";
import { getDatabaseHealth } from "@/lib/persistence";
import { runDatabaseStartupProbeForReadiness } from "@/lib/db";

function hasInternalHealthAccess(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const auth = request.headers.get("authorization");
  if (!secret || !auth || !auth.toLowerCase().startsWith("bearer ")) {
    return false;
  }
  return timingSafeStringEqual(auth.substring(7), secret);
}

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

  const isAuthorizedInternal = hasInternalHealthAccess(request);
  const publicChecks = {
    database: readiness.database.ok,
    queue: readiness.queue.ok,
    billing: readiness.billing.ok
  };

  if (!readiness.ok) {
    const response = fail("NOT_READY", "One or more critical subsystems are unavailable", {
      status: 503,
      details: isAuthorizedInternal
        ? { readiness, snapshot }
        : { checkedAt: readiness.checkedAt, checks: publicChecks },
      headers: buildSecurityHeaders(request)
    });
    await recordApiRouteMetric({ request, route: "/api/health/ready", startedAt, status: response.status });
    return response;
  }

  const response = ok(
    isAuthorizedInternal
      ? {
          status: "ready",
          readiness,
          snapshot
        }
      : {
          status: "ready",
          checkedAt: readiness.checkedAt,
          checks: publicChecks
        },
    { headers: buildSecurityHeaders(request) }
  );
  await recordApiRouteMetric({ request, route: "/api/health/ready", startedAt, status: response.status });
  return response;
}

export const GET = withApiErrorHandling(GETHandler);
