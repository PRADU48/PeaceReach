import { withApiErrorHandling } from "@/lib/error-core";
import { ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { buildSecurityHeaders } from "@/lib/security";
import { enforceRouteRateLimit } from "@/lib/request-guards";

const GETHandler = async function GET(request: Request) {
  const startedAt = Date.now();
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "health-live",
    limit: 60,
    windowMs: 60 * 1000,
    message: "Too many liveness checks. Try again later."
  });
  if (rateLimitedResponse) {
    await recordApiRouteMetric({ request, route: "/api/health/live", startedAt, status: rateLimitedResponse.status });
    return rateLimitedResponse;
  }

  const response = ok(
    {
      status: "live",
      checkedAt: new Date().toISOString()
    },
    { headers: buildSecurityHeaders(request) }
  );
  await recordApiRouteMetric({ request, route: "/api/health/live", startedAt, status: response.status });
  return response;
}

export const GET = withApiErrorHandling(GETHandler);
