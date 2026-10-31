import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { fail } from "@/lib/api-response";

type RouteRateLimitInput = {
  request: Request;
  key: string;
  limit: number;
  windowMs: number;
  message: string;
};

export async function enforceRouteRateLimit(input: RouteRateLimitInput) {
  const clientIp = getClientIp(input.request);
  const rateLimit = await checkRateLimit({
    key: `${input.key}:${clientIp}`,
    limit: input.limit,
    windowMs: input.windowMs
  });

  if (rateLimit.allowed) {
    return null;
  }

  logger.warn("throttling.route_limited", {
    routeKey: input.key,
    clientIp,
    limit: input.limit,
    windowMs: input.windowMs,
    retryAfterMs: rateLimit.retryAfterMs
  });

  return fail("RATE_LIMITED", input.message, {
    status: 429,
    request: input.request,
    headers: {
      "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000))
    },
    retryable: true
  });
}

export function rejectOversizedPayload(
  request: Request,
  input: {
    maxBytes: number;
    error?: string;
  }
) {
  const rawContentLength = request.headers.get("content-length");
  if (!rawContentLength) {
    return null;
  }

  const contentLength = Number(rawContentLength);
  if (!Number.isFinite(contentLength) || contentLength <= input.maxBytes) {
    return null;
  }

  logger.warn("throttling.payload_rejected", {
    route: new URL(request.url).pathname,
    contentLength,
    maxBytes: input.maxBytes,
    clientIp: getClientIp(request)
  });

  return fail("PAYLOAD_TOO_LARGE", input.error ?? "Payload too large", {
    status: 413,
    request
  });
}
