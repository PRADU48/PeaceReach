import { withApiErrorHandling } from "@/lib/error-core";
// Authentication: User logout endpoint
import { NextResponse } from "next/server";
import { clearAuthCookie, getCurrentUser } from "@/lib/auth";
import { invalidateUserSessions } from "@/lib/auth-session-store";
import { getRequestId } from "@/lib/request-context";
import { getClientIp } from "@/lib/rate-limit";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { enforceRouteRateLimit } from "@/lib/request-guards";

function sanitizeRedirectTarget(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }

  return value;
}

function createLogoutResponse(request: Request, asRedirect: boolean) {
  const nextUrl = new URL(request.url);
  const redirectTarget = sanitizeRedirectTarget(nextUrl.searchParams.get("next"));

  const response = asRedirect
    ? NextResponse.redirect(new URL(redirectTarget, nextUrl.origin), { status: 303 })
    : NextResponse.json({ ok: true });

  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Clear-Site-Data", '"cache","cookies","storage"');
  for (const [key, value] of Object.entries(buildSecurityHeaders(request))) {
    response.headers.set(key, value);
  }
  clearAuthCookie(response);
  return response;
}

const GETHandler = async function GET(request: Request) {
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "auth-logout-get",
    limit: 20,
    windowMs: 15 * 60 * 1000,
    message: "Too many logout requests. Try again later."
  });
  if (rateLimitedResponse) {
    return rateLimitedResponse;
  }

  const user = await getCurrentUser();
  if (user) {
    await invalidateUserSessions(user.id, "logout", {
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
      requestId: getRequestId(request)
    });
  }

  return createLogoutResponse(request, true);
}

const POSTHandler = async function POST(request: Request) {
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "auth-logout-post",
    limit: 20,
    windowMs: 15 * 60 * 1000,
    message: "Too many logout requests. Try again later."
  });
  if (rateLimitedResponse) {
    return rateLimitedResponse;
  }

  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const user = await getCurrentUser();
  if (user) {
    await invalidateUserSessions(user.id, "logout", {
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
      requestId: getRequestId(request)
    });
  }

  return createLogoutResponse(request, true);
}

export const GET = withApiErrorHandling(GETHandler);
export const POST = withApiErrorHandling(POSTHandler);
