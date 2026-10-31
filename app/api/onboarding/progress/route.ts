import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { getOnboardingProgress } from "@/lib/onboarding-progress";

function hasAuthCookie(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return false;
  }

  return (
    cookieHeader.includes("pacereach_session_v2=") ||
    cookieHeader.includes("pacereach_token=") ||
    cookieHeader.includes("pacereach_session=")
  );
}

const GETHandler = async function GET(request: Request) {
  if (!hasAuthCookie(request)) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Authentication required" } },
      { status: 401 }
    );
  }

  const access = await requireApiAccess({ request, requireLegal: true });
  if (!access.ok) {
    return access.response;
  }

  const progress = await getOnboardingProgress(access.user);
  return NextResponse.json({ progress });
}

export const GET = withApiErrorHandling(GETHandler);
