import { withApiErrorHandling } from "@/lib/error-core";
import { dbClient } from "@/lib/drizzle-client";
import { z } from "zod";
// Campaign Management: Launch campaign sending
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { launchCampaignQueue, processDueQueueForUser } from "@/lib/campaign-queue";
import {
  applyAssessment,
  assessSendRisk,
  buildComplianceApiError,
  getComplianceFingerprint,
  getComplianceOverview
} from "@/lib/compliance";
import { getClientIp } from "@/lib/rate-limit";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { getCampaignDetailById } from "@/lib/campaign-store";
import {
  assertCampaignsNotPaused,
  detectLaunchSpike,
  getUserAccountAgeDays
} from "@/lib/deliverability";
import { countSentEmailLogsForUser } from "@/lib/local-store";
import { startOfUtcDay } from "@/lib/date";
import { getWarmupGuidance } from "@/lib/warmup-guidance";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getWarmupUsageToday } from "@/lib/warmup-store";
import { getComplianceProfile } from "@/lib/compliance-store";
import { enforceCsrfProtection } from "@/lib/security";
import { getRequestContext } from "@/lib/request-context";
import { logger } from "@/lib/logger";
import { isTimezoneValidationError } from "@/lib/timezone";

const launchSchema = z.object({
  campaignId: z.string().min(2)
});

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;
  const requestContext = getRequestContext(request);

  try {
    const ip = getClientIp(request);
    const fingerprint = getComplianceFingerprint(request);
    const body = await request.json();
    const parsed = launchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const currentCompliance = await getComplianceOverview(user.id);
    const existingError = buildComplianceApiError(currentCompliance);
    if (existingError) {
      return NextResponse.json(existingError, { status: existingError.code === "ACCOUNT_LOCKED" ? 423 : 403 });
    }

    const pauseCheck = await assertCampaignsNotPaused(user.id);
    if (pauseCheck.blocked) {
      return NextResponse.json(
        { error: pauseCheck.reason, code: "DELIVERABILITY_PAUSED" },
        { status: 403 }
      );
    }

    const campaignDetail = await getCampaignDetailById(user.id, parsed.data.campaignId);
    const recipientCount = campaignDetail?.recipients?.length || 0;

    const [sentToday, accountAgeDays] = await Promise.all([
      countSentEmailLogsForUser(user.id, startOfUtcDay()),
      getUserAccountAgeDays(user.id)
    ]);
    const plan = getPlanById(user.currentPlanId);
    if (!plan) {
      return NextResponse.json({ error: "An active plan is required." }, { status: 403 });
    }

    const planLimits = getPlanUsageLimits(plan);
    if (planLimits.activeCampaignLimit !== null) {
      const activeCampaignsQuery = await dbClient.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM "Campaign"
        WHERE "userId" = ${user.id}
        AND status IN ('RUNNING', 'SCHEDULED')
      `;
      const activeCampaigns = Array.isArray(activeCampaignsQuery) 
        ? Number(activeCampaignsQuery[0]?.count ?? 0) 
        : 0;
      if (activeCampaigns >= planLimits.activeCampaignLimit) {
        return NextResponse.json(
          {
            error: "Lite allows 1 active campaign. Upgrade to Starter for unlimited campaigns."
          },
          { status: 400 }
        );
      }
    }

    const spikeCheck = detectLaunchSpike({
      recipientCount,
      sentToday,
      planDailyLimit: planLimits.dailyLimit,
      accountAgeDays
    });
    if (spikeCheck.blocked) {
      return NextResponse.json({ error: spikeCheck.reason, code: "LAUNCH_SPIKE_BLOCKED" }, { status: 403 });
    }

    const smtpAccounts = await listSmtpAccountsByUserId(user.id);
    const existingComplianceProfile = await getComplianceProfile(user.id);
    const warmupUsage = await getWarmupUsageToday(
      user.id,
      smtpAccounts.map((account) => account.fromEmail)
    );
    const warmup = getWarmupGuidance({
      plan,
      accountAgeDays,
      planDailyLimit: getPlanUsageLimits(plan).dailyLimit,
      ...(existingComplianceProfile?.sendLimitOverride !== undefined ? {complianceOverride: existingComplianceProfile.sendLimitOverride} : {}),
      smtpAccounts: smtpAccounts.map(a => ({ fromEmail: a.fromEmail, createdAt: a.createdAt ?? null })),
      usedTodayByInbox: warmupUsage
    });

    if (recipientCount > warmup.safeLaunchMax) {
      return NextResponse.json(
        {
          error: `This launch exceeds today's safe limit (${warmup.safeLaunchMax} recipients). Try a smaller batch.`,
          code: "WARMUP_LAUNCH_LIMIT",
          safeLaunchMax: warmup.safeLaunchMax
        },
        { status: 403 }
      );
    }



    const assessment = await assessSendRisk({
      userId: user.id,
      email: user.email,
      ip,
      fingerprint,
      recipientCount,
      dailyLimit: planLimits.dailyLimit
    });
    logger.info("campaign.launch.compliance_assessment_start", {
      userId: user.id,
      campaignId: parsed.data.campaignId,
      correlationId: requestContext.correlationId
    });
    const complianceProfile = await applyAssessment({
      userId: user.id,
      email: user.email,
      assessment,
      eventType: "campaign_launch_attempt",
      ip,
      fingerprint,
      metadata: {
        campaignId: parsed.data.campaignId,
        recipientCount
      }
    });
    logger.info("campaign.launch.compliance_assessment_saved", {
      userId: user.id,
      campaignId: parsed.data.campaignId,
      complianceUserId: complianceProfile.userId,
      correlationId: requestContext.correlationId
    });
    const compliance = await getComplianceOverview(complianceProfile.userId);
    const complianceError = buildComplianceApiError(compliance);
    if (complianceError) {
      return NextResponse.json(complianceError, { status: complianceError.code === "ACCOUNT_LOCKED" ? 423 : 403 });
    }

    if (
      compliance?.sendLimitOverride !== null &&
      compliance?.sendLimitOverride !== undefined &&
      recipientCount > compliance.sendLimitOverride
    ) {
      return NextResponse.json(
        {
          error: `This account is temporarily limited to ${compliance.sendLimitOverride} recipients per launch while verification is pending.`,
          code: "SEND_LIMIT_RESTRICTED",
          compliance
        },
        { status: 403 }
      );
    }

    const result = await launchCampaignQueue(user.id, parsed.data.campaignId);

    if (result.status === "running") {
      try {
        await processDueQueueForUser(user.id, 1);
      } catch (err) {
        logger.error("campaign.launch.immediate_process_error", {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    return NextResponse.json({ ok: true, result, compliance });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to launch campaign";
    if (isTimezoneValidationError(error)) {
      return NextResponse.json({ error: message, code: "INVALID_TIMEZONE" }, { status: 400 });
    }
    const status =
      /SMTP inbox|Campaign has no recipients|cannot be relaunched|Plan supports up to/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export const POST = withApiErrorHandling(POSTHandler);
