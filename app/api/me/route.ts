import { withApiErrorHandling } from "@/lib/error-core";
// User: Get current user profile
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { countCampaignsForUser } from "@/lib/local-store";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getComplianceOverview } from "@/lib/compliance";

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

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: "UNAUTHORIZED", message: "Authentication required" } },
      { status: 401 }
    );
  }

  const [campaigns, smtp, compliance] = await Promise.all([
    countCampaignsForUser(user.id),
    listSmtpAccountsByUserId(user.id),
    getComplianceOverview(user.id)
  ]);

  return NextResponse.json({
    user,
    compliance,
    stats: {
      campaigns,
      smtpConfigured: smtp.length > 0,
      smtpInboxCount: smtp.length
    }
  });
}

export const GET = withApiErrorHandling(GETHandler);
