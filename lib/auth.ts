// Authentication: JWT token and cookie management

import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cache } from "react";
import { getSessionVersion } from "@/lib/auth-session-store";
import { getUserById } from "@/lib/local-store";
import { recordPerfEvent } from "@/lib/perf-observability";
import { getSiteDomain } from "@/lib/site";

export const AUTH_COOKIE_NAME = "pacereach_session_v2";
const LEGACY_COOKIE_NAMES = ["pacereach_token", "pacereach_session"];

type AuthToken = {
  userId: string;
  email: string;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: string | null;
  sessionVersion: number;
  role?: string | undefined;
};

type AuthTokenUser = Pick<
  CurrentUser,
  "id" | "email" | "currentPlanId" | "subscriptionStatus" | "subscriptionExpiresAt"
>;

export type CurrentUser = {
  id: string;
  email: string;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: Date | null;
  legalAcceptanceState: string | null;
  legalVersion: string | null;
  termsAcceptedAt: Date | null;
  privacyAcceptedAt: Date | null;
  trialActive: boolean;
};

export function createAuthTokenPayload(user: AuthTokenUser & { role?: string }, sessionVersion = 1): AuthToken {
  return {
    userId: user.id,
    email: user.email,
    currentPlanId: user.currentPlanId,
    subscriptionStatus: user.subscriptionStatus,
    subscriptionExpiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
    sessionVersion,
    role: user.role
  };
}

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

export function signAuthToken(payload: AuthToken) {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: "7d" });
}

export function verifyAuthToken(token: string) {
  try {
    return jwt.verify(token, getJwtSecret()) as AuthToken;
  } catch {
    return null;
  }
}

export function setAuthCookie(response: NextResponse, token: string) {
  const isProduction = process.env.NODE_ENV === "production";

  // Clear legacy cookie names first to avoid stale auth conflicts.
  clearAuthCookie(response);

  response.cookies.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction ? true : false,
    path: "/",
    priority: "high",
    // Keep cookie lifetime aligned with JWT expiry (7d) to reduce "random logouts"
    // and stale-session issues during development.
    maxAge: 60 * 60 * 24 * 7
  });
}

export function clearAuthCookie(response: NextResponse) {
  const isProduction = process.env.NODE_ENV === "production";
  const cookieNames = [AUTH_COOKIE_NAME, ...LEGACY_COOKIE_NAMES];
  const expiredAt = new Date(0);

  for (const cookieName of cookieNames) {
    response.cookies.set(cookieName, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction ? true : false,
      path: "/",
      maxAge: 0,
      expires: expiredAt
    });

    const cookieDomain = getSiteDomain();
    if (cookieDomain && cookieDomain !== "localhost" && !/^\d+\.\d+\.\d+\.\d+$/.test(cookieDomain)) {
      const bareDomain = cookieDomain.replace(/^www\./, "");
      response.cookies.set(cookieName, "", {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction ? true : false,
        path: "/",
        domain: `.${bareDomain}`,
        maxAge: 0,
        expires: expiredAt
      });

      response.cookies.set(cookieName, "", {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction ? true : false,
        path: "/",
        domain: bareDomain,
        maxAge: 0,
        expires: expiredAt
      });
    }
  }
}

export const getCurrentUser = cache(async function getCurrentUser(): Promise<CurrentUser | null> {
  const startedAt = Date.now();
  const cookieStore = await cookies();
  const token =
    cookieStore.get(AUTH_COOKIE_NAME)?.value ||
    LEGACY_COOKIE_NAMES.map((name) => cookieStore.get(name)?.value).find(Boolean);
  if (!token) {
    recordPerfEvent({
      kind: "auth",
      at: new Date().toISOString(),
      operation: "getCurrentUser",
      success: false,
      durationMs: Date.now() - startedAt
    });
    return null;
  }

  const decoded = verifyAuthToken(token);
  if (!decoded) {
    recordPerfEvent({
      kind: "auth",
      at: new Date().toISOString(),
      operation: "getCurrentUser",
      success: false,
      durationMs: Date.now() - startedAt
    });
    return null;
  }

  const currentSessionVersion = await getSessionVersion(decoded.userId);
  if (decoded.sessionVersion !== currentSessionVersion) {
    recordPerfEvent({
      kind: "auth",
      at: new Date().toISOString(),
      operation: "getCurrentUser",
      success: false,
      durationMs: Date.now() - startedAt
    });
    return null;
  }

  const user = await getUserById(decoded.userId);
  if (!user) {
    recordPerfEvent({
      kind: "auth",
      at: new Date().toISOString(),
      operation: "getCurrentUser",
      success: false,
      durationMs: Date.now() - startedAt
    });
    return null;
  }

  recordPerfEvent({
    kind: "auth",
    at: new Date().toISOString(),
    operation: "getCurrentUser",
    success: true,
    durationMs: Date.now() - startedAt
  });
  return {
    id: user.id,
    email: user.email,
    currentPlanId: user.currentPlanId,
    subscriptionStatus: user.subscriptionStatus,
    subscriptionExpiresAt: user.subscriptionExpiresAt,
    legalAcceptanceState: user.legalAcceptanceState,
    legalVersion: user.legalVersion,
    termsAcceptedAt: user.termsAcceptedAt,
    privacyAcceptedAt: user.privacyAcceptedAt,
    trialActive: user.trialActive === true
  };
});
