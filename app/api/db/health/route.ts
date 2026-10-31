import { withApiErrorHandling } from "@/lib/error-core";
import { fail, ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { buildSecurityHeaders, timingSafeStringEqual } from "@/lib/security";
import { getStartupReadinessSnapshot } from "@/lib/system-readiness";
import { enforceRouteRateLimit } from "@/lib/request-guards";
import { getSystemLoadSnapshot } from "@/lib/system-config";
import { getDatabaseHealth } from "@/lib/persistence";

function authorizeInternalRequest(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  const hasToken = auth ? auth.toLowerCase().startsWith("bearer ") : false;
  const token = hasToken ? auth!.substring(7) : "";

  if (process.env.NODE_ENV !== "production") {
    return secret ? (hasToken && timingSafeStringEqual(token, secret)) : true;
  }

  return Boolean(secret) && hasToken && timingSafeStringEqual(token, secret);
}

const GETHandler = async function GET(request: Request) {
  const startedAt = Date.now();
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "db-health",
    limit: 20,
    windowMs: 60 * 1000,
    message: "Too many health requests. Try again later."
  });
  if (rateLimitedResponse) {
    await recordApiRouteMetric({ request, route: "/api/db/health", startedAt, status: rateLimitedResponse.status });
    return rateLimitedResponse;
  }

  if (!authorizeInternalRequest(request)) {
    const response = fail("UNAUTHORIZED", "Unauthorized", { status: 401, headers: buildSecurityHeaders(request) });
    await recordApiRouteMetric({ request, route: "/api/db/health", startedAt, status: response.status });
    return response;
  }

  const databaseHealth = await getDatabaseHealth();
  const snapshot = await getSystemLoadSnapshot(databaseHealth);
  const readiness = await getStartupReadinessSnapshot({ databaseHealth, loadSnapshot: snapshot });
  if (!readiness.ok) {
    const response = fail("SYSTEM_UNHEALTHY", "System health check failed", {
      status: 503,
      details: { readiness, snapshot },
      headers: buildSecurityHeaders(request)
    });
    await recordApiRouteMetric({ request, route: "/api/db/health", startedAt, status: response.status });
    return response;
  }

  const response = ok(
    {
      readiness,
      snapshot
    },
    { headers: buildSecurityHeaders(request) }
  );
  await recordApiRouteMetric({ request, route: "/api/db/health", startedAt, status: response.status });
  return response;
}

export const GET = withApiErrorHandling(GETHandler);
