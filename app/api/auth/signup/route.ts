import { withApiErrorHandling } from "@/lib/error-core";
// Authentication: User signup endpoint
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { recordLoginSuccess, recordSecurityEvent } from "@/lib/auth-session-store";
import { ensureDefaultTemplates } from "@/lib/default-templates";
import { createAuthTokenPayload, setAuthCookie, signAuthToken } from "@/lib/auth";
import { createUser, userExists } from "@/lib/local-store";
import { checkRateLimits, getClientIp } from "@/lib/rate-limit";
import {
  applyAssessment,
  assessSignupRisk,
  buildComplianceApiError,
  getComplianceFingerprint,
  getComplianceOverview,
  maybeSendVerificationEmail
} from "@/lib/compliance";
import {
  LEGAL_ACCEPTANCE_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_OF_SERVICE_VERSION
} from "@/lib/legal";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { getRequestId } from "@/lib/request-context";
import { recordMetric } from "@/lib/telemetry";
import { getSignupAvailability } from "@/lib/system-config";
import { rejectOversizedPayload } from "@/lib/request-guards";
import { verifySignupProtection } from "@/lib/signup-protection";
import { getDatabaseRuntimeStatus, pool } from "@/lib/db";
import { isDatabaseUnavailable } from "@/lib/shared-persistence";
import { isTimezoneValidationError } from "@/lib/timezone";
import { requestBetaAccessV2, hasBetaOverride } from "@/lib/beta-access";

import { signupSchema } from "@/lib/auth-validation";

const POSTHandler = async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const csrfResponse = enforceCsrfProtection(request);
    if (csrfResponse) {
      const response = csrfResponse;
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const payloadTooLargeResponse = rejectOversizedPayload(request, {
      maxBytes: 16 * 1024,
      error: "Signup payload too large"
    });
    if (payloadTooLargeResponse) {
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: payloadTooLargeResponse.status });
      return payloadTooLargeResponse;
    }

    const ip = getClientIp(request);
    const userAgent = request.headers.get("user-agent");
    const requestId = getRequestId(request);
    const fingerprint = getComplianceFingerprint(request);
    const rateLimit = await checkRateLimits([
      {
        key: `signup_v2:ip:${ip}`,
        limit: 5,
        windowMs: 60 * 60 * 1000
      },
      {
        key: `signup_v2:burst:${ip}`,
        limit: 3,
        windowMs: 10 * 60 * 1000
      }
    ]);
    if (!rateLimit.allowed) {
      const response = NextResponse.json(
        { error: "Too many signup attempts. Try again later." },
        {
          status: 429,
          headers: {
            ...buildSecurityHeaders(request),
            "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000))
          }
        }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const body = await request.json();
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      const errors = parsed.error.errors;
      let errorMessage = "Invalid form submission.";

      const missingLegal = errors.some((e) => e.path.includes("acceptedTerms") || e.path.includes("acceptedPrivacy"));
      const invalidPassword = errors.find((e) => e.path.includes("password"));
      const invalidEmail = errors.find((e) => e.path.includes("email"));
      const invalidHoneypot = errors.find((e) => e.path.includes("honeypot"));

      if (missingLegal) {
        errorMessage = "You must accept both the Terms of Service and Privacy Policy to create an account.";
      } else if (invalidPassword) {
        errorMessage = "Password must be at least 8 characters.";
      } else if (invalidEmail) {
        errorMessage = "Please enter a valid email address.";
      } else if (invalidHoneypot) {
        errorMessage = "Spam check failed. Please do not fill out the hidden honeypot field.";
      } else {
        errorMessage = errors[0]?.message || errorMessage;
      }

      const response = NextResponse.json(
        { error: errorMessage },
        { status: 400, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const signupProtection = await verifySignupProtection({
      request,
      startedAt: parsed.data.startedAt ?? null,
      honeypot: parsed.data.honeypot,
      captchaToken: parsed.data.captchaToken
    });
    if (!signupProtection.ok) {
      const response = NextResponse.json(
        {
          success: false,
          error: signupProtection.message,
          code: signupProtection.code
        },
        { status: 403, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const email = parsed.data.email.toLowerCase();

    const betaOverride = await hasBetaOverride(request);
    const signupAvailability = await getSignupAvailability();
    if (!signupAvailability.allowed && !betaOverride) {
      const response = NextResponse.json(
        { error: "Waitlist active" },
        { status: 403, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    if (
      parsed.data.legalVersion !== LEGAL_ACCEPTANCE_VERSION ||
      parsed.data.termsVersion !== TERMS_OF_SERVICE_VERSION ||
      parsed.data.privacyVersion !== PRIVACY_POLICY_VERSION
    ) {
      const response = NextResponse.json(
        { error: "Legal acceptance version is out of date. Refresh and try again." },
        { status: 400, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const existing = await userExists(email);
    if (existing) {
      const response = NextResponse.json({ error: "Email already exists" }, { status: 409, headers: buildSecurityHeaders(request) });
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const createdUser = await createUser(email, passwordHash, {
      acceptedAt: new Date()
    });
    if (!createdUser) {
      throw new Error("Failed to create user account.");
    }
    const user = createdUser as { id: string; email: string };
    const seat = await requestBetaAccessV2({
      userId: user.id,
      workspaceId: user.id,
      requestedPlan: "lite",
      bypassLimits: betaOverride
    });
    if (seat.status === "waitlisted") {
      await pool.query(`DELETE FROM "User" WHERE id = $1`, [user.id]);
      const response = NextResponse.json(
        { error: "Waitlist active" },
        { status: 403, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }
    const { sessionVersion } = await recordLoginSuccess(user.id, {
      ipAddress: ip,
      userAgent,
      requestId
    });
    const assessment = await assessSignupRisk({
      email,
      ip,
      fingerprint,
      malformed: false
    });
    await applyAssessment({
      userId: user.id,
      email,
      assessment,
      eventType: "signup_attempt",
      ip,
      fingerprint,
      metadata: {
        source: "signup"
      }
    });
    await maybeSendVerificationEmail(user.id, email);

    await ensureDefaultTemplates(user.id);

    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("user_signup", user.id, { email });

    const compliance = await getComplianceOverview(user.id);
    const complianceError = buildComplianceApiError(compliance);
    const redirectTo = compliance?.enforcementLevel === "critical" ? "/account-suspended" : "/onboarding";
    const token = signAuthToken(
      createAuthTokenPayload({
        id: user.id,
        email: user.email,
        currentPlanId: null,
        subscriptionStatus: null,
        subscriptionExpiresAt: null,
        role: "USER"
      }, sessionVersion)
    );
    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email
        },
        compliance,
        redirectTo
      },
      { status: 201, headers: buildSecurityHeaders(request) }
    );

    setAuthCookie(response, token);
    response.headers.set("X-Redirect-To", redirectTo);
    if (complianceError) {
      response.headers.set("X-Compliance-Code", complianceError.code);
    }
    await recordMetric({
      category: "auth",
      name: "signup.success",
      tags: { userId: user.id, complianceLevel: compliance?.enforcementLevel ?? "none" },
      request
    });
    await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Signup failed";
    if (isTimezoneValidationError(error)) {
      const response = NextResponse.json(
        { error: message, code: "INVALID_TIMEZONE" },
        { status: 400, headers: buildSecurityHeaders(request) }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status, error });
      return response;
    }
    if (isDatabaseUnavailable(error)) {
      const response = NextResponse.json(
        {
          error: "Signup is temporarily unavailable due to database connectivity.",
          code: "AUTH_BACKEND_UNAVAILABLE",
          retryable: true
        },
        {
          status: 503,
          headers: {
            ...buildSecurityHeaders(request),
            "Retry-After": "10"
          }
        }
      );
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status, error });
      return response;
    }

    if (/User cap reached \((200|500|50)\)/.test(message)) {
      const response = NextResponse.json({ error: "Waitlist active" }, { status: 403, headers: buildSecurityHeaders(request) });
      await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status });
      return response;
    }
    await recordSecurityEvent({
      eventType: "auth.signup.error",
      severity: "error",
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
      requestId: getRequestId(request),
      metadata: { message }
    });
    const response = NextResponse.json(
      {
        error: message,
        dbRuntime: getDatabaseRuntimeStatus()
      },
      { status: 500, headers: buildSecurityHeaders(request) }
    );
    await recordApiRouteMetric({ request, route: "/api/auth/signup", startedAt, status: response.status, error });
    return response;
  }
}

export const POST = withApiErrorHandling(POSTHandler);
