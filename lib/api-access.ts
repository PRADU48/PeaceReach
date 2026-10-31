import { NextResponse } from "next/server";
import type { CurrentUser } from "@/lib/auth";
import { getCurrentUser } from "@/lib/auth";
import { getComplianceOverview, type ComplianceOverview } from "@/lib/compliance";
import { hasAcceptedRequiredLegal, LEGAL_ACCEPTANCE_VERSION } from "@/lib/legal";
import { hasAccessibleSubscription } from "@/lib/plan-limits";
import { buildSecurityHeaders } from "@/lib/security";

export type ApiAccessErrorCode =
  | "AUTH_REQUIRED"
  | "LEGAL_ACCEPTANCE_REQUIRED"
  | "PLAN_REQUIRED"
  | "ACCOUNT_LOCKED";

export type ApiAccessErrorBody = {
  error: string;
  code: ApiAccessErrorCode;
  redirectTo: string;
  legalVersionRequired?: string | undefined;
  compliance?: ComplianceOverview | null | undefined;
};

type ApiAccessFailure = {
  ok: false;
  response: NextResponse<ApiAccessErrorBody>;
};

type ApiAccessSuccess = {
  ok: true;
  user: CurrentUser;
  compliance: ComplianceOverview | null;
};

export type ApiAccessResult = ApiAccessFailure | ApiAccessSuccess;

type ApiAccessOptions = {
  request: Request;
  requireLegal?: boolean | undefined;
  requirePlan?: boolean | undefined;
};

const AUTH_COOKIE_NAMES = ["pacereach_session_v2", "pacereach_token", "pacereach_session"] as const;

function requestHasAuthCookie(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return false;
  }

  return AUTH_COOKIE_NAMES.some((name) => cookieHeader.includes(`${name}=`));
}

function jsonAccessError(request: Request, body: ApiAccessErrorBody, status: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      ...buildSecurityHeaders(request)
    }
  });
}

function getSafeNextPath(request: Request) {
  const requestUrl = new URL(request.url);
  const referer = request.headers.get("referer");

  if (referer) {
    try {
      const refererUrl = new URL(referer);
      if (refererUrl.origin === requestUrl.origin && refererUrl.pathname.startsWith("/") && !refererUrl.pathname.startsWith("//")) {
        return `${refererUrl.pathname}${refererUrl.search}`;
      }
    } catch {
      // Ignore malformed referer values.
    }
  }

  return "/dashboard";
}

export async function requireApiAccess({
  request,
  requireLegal = false,
  requirePlan = false
}: ApiAccessOptions): Promise<ApiAccessResult> {
  if (!requestHasAuthCookie(request)) {
    const nextPath = getSafeNextPath(request);
    return {
      ok: false,
      response: jsonAccessError(
        request,
        {
          error: "Authentication required.",
          code: "AUTH_REQUIRED",
          redirectTo: `/login?next=${encodeURIComponent(nextPath)}`
        },
        401
      )
    };
  }

  const user = await getCurrentUser();

  if (!user) {
    const nextPath = getSafeNextPath(request);
    return {
      ok: false,
      response: jsonAccessError(
        request,
        {
          error: "Authentication required.",
          code: "AUTH_REQUIRED",
          redirectTo: `/login?next=${encodeURIComponent(nextPath)}`
        },
        401
      )
    };
  }

  const nextPath = getSafeNextPath(request);
  const compliance = await getComplianceOverview(user.id);

  if (compliance?.enforcementLevel === "critical") {
    return {
      ok: false,
      response: jsonAccessError(
        request,
        {
          error: "This account is temporarily suspended pending review.",
          code: "ACCOUNT_LOCKED",
          redirectTo: "/account-suspended",
          compliance
        },
        423
      )
    };
  }

  if (requireLegal && !hasAcceptedRequiredLegal(user)) {
    return {
      ok: false,
      response: jsonAccessError(
        request,
        {
          error: "You must accept the latest Terms of Service and Privacy Policy before using this feature.",
          code: "LEGAL_ACCEPTANCE_REQUIRED",
          redirectTo: `/legal?next=${encodeURIComponent(nextPath)}`,
          legalVersionRequired: LEGAL_ACCEPTANCE_VERSION,
          compliance
        },
        403
      )
    };
  }

  if (requirePlan && !(await hasAccessibleSubscription(user.currentPlanId, user.subscriptionStatus, user.subscriptionExpiresAt, user.id))) {
    return {
      ok: false,
      response: jsonAccessError(
        request,
        {
          error: "An active self-serve plan is required for this feature.",
          code: "PLAN_REQUIRED",
          redirectTo: "/onboarding",
          compliance
        },
        403
      )
    };
  }

  return {
    ok: true,
    user,
    compliance
  };
}
