import { NextResponse } from "next/server";
import { recordLoginSuccess, recordSecurityEvent } from "@/lib/auth-session-store";
import { createAuthTokenPayload, setAuthCookie, signAuthToken } from "@/lib/auth";
import { hasBetaOverride, requestBetaAccessV2 } from "@/lib/beta-access";
import {
  applyAssessment,
  assessSignupRisk,
  getComplianceFingerprint,
  getComplianceOverview,
  maybeSendVerificationEmail
} from "@/lib/compliance";
import { encryptValue } from "@/lib/crypto";
import { ensureDefaultTemplates } from "@/lib/default-templates";
import { pool } from "@/lib/db";
import { getHighestUserRole } from "@/lib/rbac";
import { checkRateLimits, getClientIp } from "@/lib/rate-limit";
import { requireApiAccess } from "@/lib/api-access";
import { buildSecurityHeaders } from "@/lib/security";
import { getRequestId } from "@/lib/request-context";
import { createUser, getAuthUserByEmail } from "@/lib/local-store";
import { listSmtpAccountsByUserId, saveSmtpAccount } from "@/lib/smtp-store";
import { getSignupAvailability } from "@/lib/system-config";
import {
  hasAcceptedRequiredLegal,
  LEGAL_ACCEPTANCE_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_OF_SERVICE_VERSION
} from "@/lib/legal";
import {
  buildStoredGmailCredentials,
  getSessionEmail,
  getSupabaseServerClient,
  type OAuthMode
} from "@/lib/supabase-oauth";
import { hasAccessibleSubscription } from "@/lib/plan-limits";

function sanitizeMode(value: string | null): OAuthMode {
  if (value === "signup" || value === "connect") {
    return value;
  }
  return "login";
}

function sanitizeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }
  return value;
}

async function saveGmailAccountForUser(userId: string, email: string, encryptedPassword: string) {
  const existingAccounts = await listSmtpAccountsByUserId(userId);
  const duplicate = existingAccounts.find(
    (account) => account.fromEmail.trim().toLowerCase() === email
  );

  await saveSmtpAccount(userId, {
    ...(duplicate?.id ? { id: duplicate.id } : {}),
    host: "gmail",
    port: 443,
    username: email,
    encryptedPassword,
    fromEmail: email,
    secure: true
  });

  const { trackEvent } = await import("@/lib/event-tracker");
  await trackEvent("smtp_connected", userId, { host: "gmail", fromEmail: email, isNew: !duplicate });
}

function redirectWithError(requestUrl: URL, mode: OAuthMode, error: string) {
  const path = mode === "connect" ? "/inboxes" : mode === "signup" ? "/signup" : "/login";
  return NextResponse.redirect(new URL(`${path}?error=${encodeURIComponent(error)}`, requestUrl.origin));
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const mode = sanitizeMode(requestUrl.searchParams.get("mode"));
  const code = requestUrl.searchParams.get("code");
  const error = requestUrl.searchParams.get("error");
  const nextPath = sanitizeNext(requestUrl.searchParams.get("next"));
  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent");
  const requestId = getRequestId(request);

  if (error) {
    return redirectWithError(requestUrl, mode, error === "access_denied" ? "google_testing_mode" : error);
  }

  if (!code) {
    return redirectWithError(requestUrl, mode, "missing_code");
  }

  if (mode === "signup") {
    const legalVersion = requestUrl.searchParams.get("legalVersion");
    const termsVersion = requestUrl.searchParams.get("termsVersion");
    const privacyVersion = requestUrl.searchParams.get("privacyVersion");
    if (
      legalVersion !== LEGAL_ACCEPTANCE_VERSION ||
      termsVersion !== TERMS_OF_SERVICE_VERSION ||
      privacyVersion !== PRIVACY_POLICY_VERSION
    ) {
      return redirectWithError(requestUrl, mode, "legal_acceptance_required");
    }
  }

  const rateLimit = await checkRateLimits([
    {
      key: `oauth-google:${mode}:ip:${ip}`,
      limit: mode === "signup" ? 5 : 15,
      windowMs: 15 * 60 * 1000
    }
  ]);
  if (!rateLimit.allowed) {
    return redirectWithError(requestUrl, mode, "too_many_oauth_attempts");
  }

  const supabase = await getSupabaseServerClient();
  const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  const session = data.session;
  if (exchangeError || !session) {
    return redirectWithError(requestUrl, mode, exchangeError?.message || "supabase_oauth_exchange_failed");
  }

  const email = getSessionEmail(session);
  if (!email) {
    return redirectWithError(requestUrl, mode, "missing_google_email");
  }

  const gmailCredentials = buildStoredGmailCredentials(session);
  if (!gmailCredentials) {
    return redirectWithError(requestUrl, mode, "missing_gmail_token");
  }

  if (mode === "connect") {
    const access = await requireApiAccess({
      request,
      requireLegal: true,
      requirePlan: true
    });
    if (!access.ok) {
      return access.response;
    }

    await saveGmailAccountForUser(access.user.id, email, encryptValue(JSON.stringify(gmailCredentials)));
    return NextResponse.redirect(new URL("/inboxes?success=gmail_connected", requestUrl.origin));
  }

  let user = await getAuthUserByEmail(email);
  const isExistingUser = Boolean(user);

  if (!user) {
    if (mode !== "signup") {
      return NextResponse.redirect(new URL(`/signup?email=${encodeURIComponent(email)}`, requestUrl.origin));
    }

    const signupAvailability = await getSignupAvailability();
    const betaOverride = await hasBetaOverride(request);
    if (!signupAvailability.allowed && !betaOverride) {
      return redirectWithError(requestUrl, mode, "waitlist_active");
    }

    const createdUser = await createUser(email, null, { acceptedAt: new Date() });
    if (!createdUser) {
      throw new Error("Failed to create OAuth user account.");
    }

    const seat = await requestBetaAccessV2({
      userId: createdUser.id,
      workspaceId: createdUser.id,
      requestedPlan: "lite",
      bypassLimits: betaOverride
    });
    if (seat.status === "waitlisted") {
      await pool.query(`DELETE FROM "User" WHERE id = $1`, [createdUser.id]);
      return redirectWithError(requestUrl, mode, "waitlist_active");
    }

    const fingerprint = getComplianceFingerprint(request);
    const assessment = await assessSignupRisk({
      email,
      ip,
      fingerprint,
      malformed: false
    });
    await applyAssessment({
      userId: createdUser.id,
      email,
      assessment,
      eventType: "signup_attempt",
      ip,
      fingerprint,
      metadata: {
        source: "supabase_google_oauth"
      }
    });
    await maybeSendVerificationEmail(createdUser.id, email);
    await ensureDefaultTemplates(createdUser.id);

    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("user_signup", createdUser.id, { email, provider: "google" });

    user = await getAuthUserByEmail(email);
  }

  if (!user) {
    throw new Error("OAuth user lookup failed after account creation.");
  }

  await saveGmailAccountForUser(user.id, email, encryptValue(JSON.stringify(gmailCredentials)));

  const { sessionVersion } = await recordLoginSuccess(user.id, {
    ipAddress: ip,
    userAgent,
    requestId
  });
  const compliance = await getComplianceOverview(user.id);
  const role = await getHighestUserRole(user.id);
  const hasActivePlan = await hasAccessibleSubscription(
    user.currentPlanId,
    user.subscriptionStatus,
    user.subscriptionExpiresAt,
    user.id
  );
  const redirectTo =
    compliance?.enforcementLevel === "critical"
      ? "/account-suspended"
      : !hasAcceptedRequiredLegal(user)
        ? "/legal"
        : nextPath ?? (hasActivePlan ? "/dashboard" : "/onboarding");

  const response = NextResponse.redirect(new URL(redirectTo, requestUrl.origin));
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  for (const [key, value] of Object.entries(buildSecurityHeaders(request))) {
    response.headers.set(key, value);
  }
  setAuthCookie(
    response,
    signAuthToken(
      createAuthTokenPayload({
        id: user.id,
        email: user.email,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        role
      }, sessionVersion)
    )
  );

  if (isExistingUser) {
    await recordSecurityEvent({
      eventType: "auth.oauth.login",
      severity: "info",
      userId: user.id,
      ipAddress: ip,
      userAgent,
      requestId,
      metadata: { provider: "google" }
    });
  }

  return response;
}
