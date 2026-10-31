import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { getDeliverabilityOverview, getUserAccountAgeDays } from "@/lib/deliverability";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { getComplianceProfile } from "@/lib/compliance-store";
import { checkDomainHealth } from "@/lib/domain-health";
import { getWarmupGuidance } from "@/lib/warmup-guidance";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getWarmupUsageToday } from "@/lib/warmup-store";
import { getTrialSendLimit } from "@/lib/trial";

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

  const access = await requireApiAccess({ request, requireLegal: true, requirePlan: true });
  if (!access.ok) {
    return access.response;
  }

  const plan = getPlanById(access.user.currentPlanId);
  if (!plan) {
    return NextResponse.json({ error: "An active plan is required." }, { status: 403 });
  }
  const planLimits = getPlanUsageLimits(plan);
  const [complianceProfile, smtpAccounts, accountAgeDays] = await Promise.all([
    getComplianceProfile(access.user.id),
    listSmtpAccountsByUserId(access.user.id),
    getUserAccountAgeDays(access.user.id)
  ]);
  const trialLimit = getTrialSendLimit(access.user);

  const warmupUsage = await getWarmupUsageToday(
    access.user.id,
    smtpAccounts.map((account) => account.fromEmail)
  );

  const warmup = getWarmupGuidance({
    plan,
    accountAgeDays,
    planDailyLimit: planLimits.dailyLimit,
    ...(complianceProfile?.sendLimitOverride !== undefined ? {complianceOverride: complianceProfile.sendLimitOverride} : {}),
    smtpAccounts: smtpAccounts.map(a => ({ fromEmail: a.fromEmail, createdAt: a.createdAt ?? null })),
    usedTodayByInbox: warmupUsage
  });

  const [domainReport, overview] = await Promise.all([
    checkDomainHealth({
      fromEmail: smtpAccounts[0]?.fromEmail ?? null
    }),
    getDeliverabilityOverview({
      userId: access.user.id,
      planDailyLimit: planLimits.dailyLimit,
      ...(complianceProfile?.sendLimitOverride !== undefined ? {complianceSendLimitOverride: complianceProfile.sendLimitOverride} : {}),
      trialLimit,
      warmup: {
        stageLabel: warmup.stageLabel,
        recommendedDailyMax: warmup.recommendedDailyMax,
        safeLaunchMax: warmup.safeLaunchMax,
        warnings: warmup.warnings,
        recommendations: warmup.recommendations
      }
    })
  ]);

  return NextResponse.json({ overview, warmup, domainReport, compliance: access.compliance });
}

export const GET = withApiErrorHandling(GETHandler);
