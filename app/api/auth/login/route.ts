import { withApiErrorHandling, appErrors } from "@/lib/error-core";
// Authentication: User login endpoint
import bcrypt from "bcryptjs";
import { z } from "zod";
import { NextResponse } from "next/server";
import { assertUserLoginAllowed, recordLoginFailure, recordLoginSuccess } from "@/lib/auth-session-store";
import { createAuthTokenPayload, setAuthCookie, signAuthToken } from "@/lib/auth";
import { getAuthUserByEmail } from "@/lib/local-store";
import { getHighestUserRole } from "@/lib/rbac";
import { hasAccessibleSubscription } from "@/lib/plan-limits";
import { checkRateLimits, getClientIp } from "@/lib/rate-limit";
import { hasAcceptedRequiredLegal } from "@/lib/legal";
import { getComplianceOverview } from "@/lib/compliance";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { getRequestId } from "@/lib/request-context";
import { recordMetric } from "@/lib/telemetry";
import { rejectOversizedPayload } from "@/lib/request-guards";

import { isPrivilegedDevEmail } from "@/lib/dev-access";
import { USER_ROLES } from "@/lib/billing/constants";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

const POSTHandler = async function POST(request: Request) {
  const startedAt = Date.now();

  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    throw appErrors.forbidden("CSRF token missing or invalid");
  }

  const payloadTooLargeResponse = rejectOversizedPayload(request, {
    maxBytes: 12 * 1024,
    error: "Login payload too large"
  });
  if (payloadTooLargeResponse) {
    throw appErrors.badRequest("Login payload too large");
  }

  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent");
  const requestId = getRequestId(request);
  const rateLimit = await checkRateLimits([
    {
      key: `login:ip:${ip}`,
      limit: 8,
      windowMs: 15 * 60 * 1000
    },
    {
      key: `login:burst:${ip}`,
      limit: 4,
      windowMs: 60 * 1000
    }
  ]);

  if (!rateLimit.allowed) {
    throw appErrors.rateLimited("Too many login attempts. Try again later.");
  }

  const body = await request.json();
  const parsed = loginSchema.safeParse(body);

  if (!parsed.success) {
    throw appErrors.badRequest("Invalid credentials");
  }

  const email = parsed.data.email.toLowerCase();
  const isDevLogin = process.env.NODE_ENV !== "production" && isPrivilegedDevEmail(email);

  if (!isDevLogin) {
    const credentialRateLimit = await checkRateLimits([
      {
        key: `login:user:${email}`,
        limit: 12,
        windowMs: 15 * 60 * 1000
      }
    ]);

    if (!credentialRateLimit.allowed) {
      throw appErrors.rateLimited("Too many login attempts. Try again later.");
    }
  }

  const user = await getAuthUserByEmail(email);

  if (!user) {
    await recordMetric({
      category: "auth",
      name: "login.failure",
      tags: { reason: "user_not_found" },
      request
    });
    throw appErrors.unauthorized("Invalid credentials");
  }

  if (!isDevLogin) {
    const loginAllowed = await assertUserLoginAllowed(user.id);
    if (!loginAllowed.allowed) {
      throw appErrors.rateLimited("Too many login attempts. Try again later.");
    }

    if (!user.passwordHash) {
      throw appErrors.unauthorized("This account has no password set. Please sign up again or reset your account.");
    }

    const validPassword = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!validPassword) {
      await recordLoginFailure(user.id, {
        ipAddress: ip,
        userAgent,
        requestId
      });
      await recordMetric({
        category: "auth",
        name: "login.failure",
        tags: { reason: "invalid_password", userId: user.id },
        request
      });
      throw appErrors.unauthorized("Invalid credentials");
    }
  }

  const { sessionVersion } = await recordLoginSuccess(user.id, {
    ipAddress: ip,
    userAgent,
    requestId
  });

  const hasActivePlan = isDevLogin
    ? true
    : await hasAccessibleSubscription(
        user.currentPlanId,
        user.subscriptionStatus,
        user.subscriptionExpiresAt,
        user.id
      );
  const compliance = isDevLogin ? null : await getComplianceOverview(user.id);
  const role = isDevLogin ? USER_ROLES.SUPER_ADMIN : await getHighestUserRole(user.id);
  const token = signAuthToken(
    createAuthTokenPayload({
      id: user.id,
      email: user.email,
      currentPlanId: isDevLogin ? "starter" : user.currentPlanId,
      subscriptionStatus: isDevLogin ? "ACTIVE" : user.subscriptionStatus,
      subscriptionExpiresAt: isDevLogin ? new Date("2099-12-31T00:00:00.000Z") : user.subscriptionExpiresAt,
      role
    }, sessionVersion)
  );
  const redirectTo =
    compliance?.enforcementLevel === "critical"
      ? "/account-suspended"
      : !hasAcceptedRequiredLegal(user) && !isDevLogin
        ? "/legal"
        : hasActivePlan
          ? "/dashboard"
          : "/onboarding";

  const response = NextResponse.json(
    {
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email
        },
        compliance,
        redirectTo
      }
    },
    { status: 200, headers: buildSecurityHeaders(request) }
  );

  setAuthCookie(response, token);
  response.headers.set("X-Redirect-To", redirectTo);
  await recordMetric({
    category: "auth",
    name: "login.success",
    tags: { userId: user.id, complianceLevel: compliance?.enforcementLevel ?? "none" },
    request
  });
  await recordApiRouteMetric({ request, route: "/api/auth/login", startedAt, status: 200 });
  return response;
}

export const POST = withApiErrorHandling(POSTHandler);
