import { getUserCampaignSummaries, getUserDashboardStats } from "@/lib/campaign-store";
import { getFeatureWorkspace } from "@/lib/feature-center-store";
import { FEATURE_METADATA, type FeatureKey } from "@/lib/feature-access";
import { getPlanUsageLimits, planSupportsFeature } from "@/lib/plan-limits";
import type { Plan } from "@/lib/plans";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { buildWarmupLane } from "@/lib/campaign-runtime";
import { getWarmupUsageToday } from "@/lib/warmup-store";

function getWarmupSchedule(plan: Plan, sendingInboxConfigured: boolean) {
  if (!sendingInboxConfigured) {
    return ["Connect Gmail first.", "Start with 10 emails/day.", "Increase only after inbox quality stabilizes."];
  }

  const dailyLimit = plan.limits.emails_per_day;
  const checkpoints = [0.15, 0.3, 0.45, 0.6].map((ratio) => Math.max(10, Math.round(dailyLimit * ratio)));

  return [
    `Days 1-3: hold around ${checkpoints[0]} sends/day.`,
    `Days 4-7: increase toward ${checkpoints[1]} sends/day if bounce trend stays calm.`,
    `Week 2: scale into ${checkpoints[2]} sends/day and review reply quality.`,
    `Week 3+: approach ${checkpoints[3]} sends/day before using the full plan limit.`
  ];
}

function getRotationPolicy(plan: Plan, sendingInboxCount: number) {
  if (sendingInboxCount === 0) {
    return "Rotation stays blocked until at least one sending inbox is configured.";
  }

  if (!planSupportsFeature(plan, "inboxRotation")) {
    return "This plan uses one sender path at a time. Upgrade for rotation-aware distribution.";
  }

  if (sendingInboxCount < 2) {
    return "Starter rotation is available, but you need a second inbox connected before volume can be split safely.";
  }

  if (plan.limits.inboxes <= 2) {
    return "Split similar campaigns across two inboxes and keep one reserve lane for recovery.";
  }

  if (plan.limits.inboxes <= 5) {
    return "Distribute volume by segment and avoid letting one high-performing inbox absorb all traffic.";
  }

  return "Use separate inbox pools for core campaigns, experiments, and recovery to protect overall reputation.";
}

function getAuditRecommendations(input: {
  smtpConfigured: boolean;
  runningCount: number;
  sentToday: number;
  sentMonth: number;
  limit: number;
}) {
  const items: string[] = [];

  if (!input.smtpConfigured) {
    items.push("Connect Gmail before launching any deliverability-sensitive workflow.");
  }

  if (input.sentToday > input.limit * 0.8) {
    items.push("Daily sending is above 80% of your plan limit. Hold further ramps until quality remains stable.");
  }

  if (input.runningCount > 3) {
    items.push("Several campaigns are active at once. Review audience overlap before pushing more volume.");
  }

  if (input.sentMonth === 0) {
    items.push("No recent sends detected. Run a controlled warmup sequence before scaling.");
  }

  if (items.length === 0) {
    items.push("Current volume is within a stable band. Continue gradual ramps and weekly list-quality reviews.");
  }

  return items;
}

export async function getFeatureCenterData(userId: string, plan: Plan) {
  const [workspace, dashboardStats, campaigns, smtp] = await Promise.all([
    getFeatureWorkspace(userId),
    getUserDashboardStats(userId),
    getUserCampaignSummaries(userId, 12),
    listSmtpAccountsByUserId(userId)
  ]);
  const warmupUsage = await getWarmupUsageToday(
    userId,
    smtp.map((account) => account.fromEmail)
  );

  const usage = getPlanUsageLimits(plan);
  const totalSent = campaigns.reduce((sum, campaign) => sum + (campaign.stats?.sent || 0), 0);
  const totalFailed = campaigns.reduce((sum, campaign) => sum + (campaign.stats?.failed || 0), 0);
  const bounceRate = totalSent + totalFailed > 0 ? Math.round((totalFailed / (totalSent + totalFailed)) * 100) : 0;
  const smtpConfigured = smtp.length > 0;
  const dailyUsagePct = Math.min(100, Math.round((dashboardStats.sentToday / Math.max(1, usage.dailyLimit)) * 100));

  const modules = (Object.keys(FEATURE_METADATA) as FeatureKey[]).map((key) => ({
    key,
    title: FEATURE_METADATA[key].title,
    description: FEATURE_METADATA[key].description,
    enabled: planSupportsFeature(plan, key)
  }));

  return {
    workspace,
    metrics: {
      smtpConfigured,
      sentToday: dashboardStats.sentToday,
      sentMonth: dashboardStats.sentMonth,
      runningCount: dashboardStats.runningCount,
      dailyUsagePct,
      totalSent,
      totalFailed,
      bounceRate
    },
    recommendations: getAuditRecommendations({
      smtpConfigured,
      runningCount: dashboardStats.runningCount,
      sentToday: dashboardStats.sentToday,
      sentMonth: dashboardStats.sentMonth,
      limit: usage.dailyLimit
    }),
    warmupSchedule: getWarmupSchedule(plan, smtpConfigured),
    warmupLanes: smtp.map((account) =>
      buildWarmupLane(plan, {
        fromEmail: account.fromEmail,
        connectedAt: account.createdAt ?? account.updatedAt ?? null,
        usedToday: warmupUsage.get(account.fromEmail.trim().toLowerCase()) || 0
      })
    ),
    rotationPolicy: getRotationPolicy(plan, smtp.length),
    modules
  };
}
