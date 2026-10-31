import { withApiErrorHandling } from "@/lib/error-core";
// Campaign Management: List and retrieve campaigns
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { getUserCampaignSummaries } from "@/lib/campaign-store";

type CampaignListItem = {
  id: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  _count: {
    recipients: number;
    emailJobs: number;
  };
  stats: {
    sent: number;
    failed: number;
    done: number;
    percent: number;
  };
};

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const campaigns = (await getUserCampaignSummaries(user.id)) as CampaignListItem[];

  const response = NextResponse.json({
    campaigns: campaigns.map((campaign) => ({
      ...campaign,
      stats: {
        totalRecipients: campaign._count.recipients,
        totalJobs: campaign._count.emailJobs,
        sent: campaign.stats.sent,
        failed: campaign.stats.failed
      }
    }))
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const GET = withApiErrorHandling(GETHandler);
export { POST } from "@/app/api/campaigns/create/route";
