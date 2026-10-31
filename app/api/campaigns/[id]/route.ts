import { withApiErrorHandling } from "@/lib/error-core";
// Campaign Management: Get campaign details
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { getCampaignDetailById } from "@/lib/campaign-store";

const GETHandler = async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const { id } = await params;

  const campaignDetail = await getCampaignDetailById(user.id, id);

  if (!campaignDetail) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  return NextResponse.json({
    campaign: {
      ...campaignDetail.campaign,
      recipients: campaignDetail.recipients,
      followUps: campaignDetail.followUps,
      emailLogs: campaignDetail.emailLogs
    },
    stats: {
      total: campaignDetail.recipients.length,
      sent: campaignDetail.progressCounts.sentLogs,
      failed: campaignDetail.progressCounts.failedLogs
    }
  });
}

export const GET = withApiErrorHandling(GETHandler);
