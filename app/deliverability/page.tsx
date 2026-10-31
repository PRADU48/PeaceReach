import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { DeliverabilityClient } from "@/components/deliverability-client";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";
import { getDeliverabilityOverview, getUserAccountAgeDays } from "@/lib/deliverability";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { getComplianceProfile } from "@/lib/compliance-store";
import { checkDomainHealth } from "@/lib/domain-health";
import { getWarmupGuidance } from "@/lib/warmup-guidance";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getWarmupUsageToday } from "@/lib/warmup-store";
import { getTrialSendLimit, getTrialUsageState } from "@/lib/trial";
import { countSentEmailLogsForUser } from "@/lib/local-store";
import { startOfUtcDay } from "@/lib/date";

export const metadata: Metadata = createPageMetadata({
  title: "Deliverability",
  description: "Monitor bounce rates, suppressions, domain health, and sending limits.",
  path: "/deliverability",
  noIndex: true
});

export default async function DeliverabilityPage() {
  const { user, compliance } = await requireProtectedPageUser({
    nextPath: "/deliverability",
    requirePlan: true
  });

  const plan = getPlanById(user.currentPlanId);
  if (!plan) {
    throw new Error("An active plan is required.");
  }
  const planLimits = getPlanUsageLimits(plan);
  const [complianceProfile, smtpAccounts, accountAgeDays, sentToday] = await Promise.all([
    getComplianceProfile(user.id),
    listSmtpAccountsByUserId(user.id),
    getUserAccountAgeDays(user.id),
    countSentEmailLogsForUser(user.id, startOfUtcDay())
  ]);
  const trialLimit = getTrialSendLimit(user);
  const trialUsage = getTrialUsageState(sentToday, user);

  const warmupUsage = await getWarmupUsageToday(
    user.id,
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
      userId: user.id,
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

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} />

      <div className="page-header">
        <div>
          <span className="landing-kicker">Reputation &amp; Health</span>
          <h1 className="page-title">Deliverability Intelligence</h1>
          <p className="page-subtitle">
            Track sending health, DNS authentication (SPF, DKIM, DMARC), automated warmup stages, and volume limits.
          </p>
        </div>
        {compliance ? (
          <div className="page-header-actions">
            <span className="pill warning" style={{ padding: "0.375rem 0.875rem", fontSize: "0.8125rem" }}>
              Compliance: {compliance.headline}
            </span>
          </div>
        ) : null}
      </div>

      <DeliverabilityClient
        initialOverview={overview}
        initialDomainReport={domainReport}
        initialWarmup={warmup}
        trialNearLimit={trialUsage.nearLimit}
        warmupEnabled={plan.capabilities.warmup}
      />
    </main>
  );
}
