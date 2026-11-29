import { NextResponse, type NextRequest } from "next/server";
import { CORRELATION_ID_HEADER, REQUEST_ID_HEADER, TRACE_ID_HEADER } from "@/lib/request-context";
import { fail } from "@/lib/api-response";
import { logger } from "@/lib/logger";
import { jwtVerify } from "jose";

const AUTH_COOKIE_NAME = "pacereach_session_v2";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be configured in production");
  }
  return "dev-only-secret-change-this";
}

function generateNonce() {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  let binary = "";
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]!);
  }
  return btoa(binary);
}

export async function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  const nonce = generateNonce();
  requestHeaders.set("x-nonce", nonce);

  const isProduction = process.env.NODE_ENV === "production";
  const scriptSrc = isProduction
    ? `script-src 'self' 'nonce-${nonce}' https://checkout.razorpay.com https://challenges.cloudflare.com`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://challenges.cloudflare.com`;
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "form-action 'self'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    "connect-src 'self' https://api.razorpay.com https://*.supabase.co https://challenges.cloudflare.com",
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com",
    "worker-src 'self' blob:"
  ].join("; ");

  requestHeaders.set("Content-Security-Policy", csp);

  if (!requestHeaders.get(REQUEST_ID_HEADER)) {
    requestHeaders.set(REQUEST_ID_HEADER, crypto.randomUUID());
  }
  if (!requestHeaders.get(TRACE_ID_HEADER)) {
    requestHeaders.set(TRACE_ID_HEADER, requestHeaders.get(REQUEST_ID_HEADER)!);
  }
  if (!requestHeaders.get(CORRELATION_ID_HEADER)) {
    requestHeaders.set(CORRELATION_ID_HEADER, requestHeaders.get(TRACE_ID_HEADER)!);
  }

  const requestId = requestHeaders.get(REQUEST_ID_HEADER)!;

  try {
    const protectedPaths = [
      "/admin",
      "/api/admin",
      "/dashboard",
      "/campaigns",
      "/api/campaigns",
      "/inboxes",
      "/api/inboxes",
      "/templates",
      "/api/templates",
      "/history",
      "/deliverability",
      "/payments",
      "/feature-center",
      "/owner",
      "/api/owner"
    ];
    const isProtectedPath = protectedPaths.some(path => request.nextUrl.pathname.startsWith(path));

    let isAuthorized = true;

    if (isProtectedPath) {
      const session = request.cookies.get(AUTH_COOKIE_NAME)?.value;

      let isValid = false;

      if (session) {
        try {
          const secret = new TextEncoder().encode(getJwtSecret());
          const { payload } = await jwtVerify(session, secret);
          const hasValidSessionVersion =
            typeof payload.sessionVersion === "number" &&
            Number.isFinite(payload.sessionVersion) &&
            payload.sessionVersion >= 1;
          isValid = hasValidSessionVersion;

          if (
            isValid &&
            (request.nextUrl.pathname.startsWith("/admin") ||
              request.nextUrl.pathname.startsWith("/api/admin") ||
              request.nextUrl.pathname.startsWith("/owner") ||
              request.nextUrl.pathname.startsWith("/api/owner"))
          ) {
            if (payload.role !== "ADMIN" && payload.role !== "SUPER_ADMIN") {
              isAuthorized = false;
            }
          }
        } catch (_error) {
          // Token verification failed (expired, tampered, invalid)
          isValid = false;
        }
      }

      if (!isValid) {
        if (request.nextUrl.pathname.startsWith("/api/")) {
          return fail("UNAUTHORIZED", "Authentication required.", { status: 401, request });
        }
        const loginUrl = new URL("/login", request.url);
        loginUrl.searchParams.set("next", request.nextUrl.pathname);
        const redirectResponse = NextResponse.redirect(loginUrl);
        redirectResponse.cookies.delete(AUTH_COOKIE_NAME);
        redirectResponse.cookies.delete("pacereach_token");
        redirectResponse.cookies.delete("pacereach_session");
        return redirectResponse;
      }

      if (!isAuthorized) {
        return fail("FORBIDDEN", "Admin access is required for this resource.", {
          status: 403,
          request
        });
      }
    }

    const response = NextResponse.next({
      request: {
        headers: requestHeaders
      }
    });

    response.headers.set(REQUEST_ID_HEADER, requestId);
    response.headers.set(TRACE_ID_HEADER, requestHeaders.get(TRACE_ID_HEADER)!);
    response.headers.set(CORRELATION_ID_HEADER, requestHeaders.get(CORRELATION_ID_HEADER)!);

    // Basic security headers
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("X-XSS-Protection", "1; mode=block");
    response.headers.set("Content-Security-Policy", csp);

    // Ensure protected routes are never cached
    if (isProtectedPath || request.nextUrl.pathname.startsWith("/api/me")) {
      response.headers.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
      response.headers.set("Pragma", "no-cache");
    }

    return response;
  } catch (error) {
    logger.error({
      message: "middleware.crash",
      error,
      requestId,
      route: request.nextUrl.pathname
    });

    // Fallback safely instead of crashing
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return fail("INTERNAL_ERROR", "Something went wrong processing your request.", { status: 500, request });
    }

    const loginUrl = new URL("/login", request.url);
    const redirectResponse = NextResponse.redirect(loginUrl);
    redirectResponse.cookies.delete(AUTH_COOKIE_NAME);
    return redirectResponse;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"]
};
