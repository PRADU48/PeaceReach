import { buildWarmupLane, getWarmupCapForInbox, type WarmupLane } from "@/lib/campaign-runtime";
import { getEffectiveDailyCap, getVolumeRampFactor } from "@/lib/deliverability";
import type { Plan } from "@/lib/plans";

export type WarmupGuidance = {
  stage: WarmupLane["warmupStage"];
  stageLabel: string;
  recommendedDailyMax: number;
  accountRampPercent: number;
  effectiveDailyCap: number;
  safeLaunchMax: number;
  warnings: string[];
  recommendations: string[];
};

const STAGE_LABELS: Record<WarmupLane["warmupStage"], string> = {
  none: "No warmup (plan)",
  days_1_3: "Stage 1 — Inbox warming (days 1–3)",
  days_4_7: "Stage 2 — Early ramp (days 4–7)",
  week_2: "Stage 3 — Building reputation (week 2)",
  week_3_plus: "Stage 4 — Steady volume"
};

export function getWarmupStageLabel(stage: WarmupLane["warmupStage"]) {
  return STAGE_LABELS[stage];
}

export function getWarmupGuidance(input: {
  plan: Plan;
  accountAgeDays: number;
  planDailyLimit: number;
  complianceOverride?: number | null;
  smtpAccounts: Array<{ fromEmail: string; createdAt?: Date | string | null }>;
  usedTodayByInbox?: Map<string, number>;
}): WarmupGuidance {
  const effectiveDailyCap = getEffectiveDailyCap(
    input.planDailyLimit,
    input.accountAgeDays,
    input.complianceOverride
  );
  const accountRampPercent = Math.round(getVolumeRampFactor(input.accountAgeDays) * 100);

  if (input.smtpAccounts.length === 0) {
    return {
      stage: "none",
      stageLabel: "Connect Gmail to start warmup",
      recommendedDailyMax: effectiveDailyCap,
      accountRampPercent,
      effectiveDailyCap,
      safeLaunchMax: Math.min(40, effectiveDailyCap),
      warnings: [],
      recommendations: ["Connect your Gmail inbox in Inbox Settings before launching campaigns."]
    };
  }

  const lanes = input.smtpAccounts.map((account) =>
    buildWarmupLane(input.plan, {
      fromEmail: account.fromEmail,
      connectedAt: account.createdAt ?? null,
      usedToday: input.usedTodayByInbox?.get(account.fromEmail.trim().toLowerCase()) || 0
    })
  );

  const primaryLane = lanes.reduce((lowest, lane) =>
    lane.dailyCap < lowest.dailyCap ? lane : lowest
  );

  const inboxCap = Math.min(...lanes.map((lane) => lane.remainingToday + lane.usedToday));
  const recommendedDailyMax = Math.min(effectiveDailyCap, inboxCap, primaryLane.dailyCap);
  const safeLaunchMax = Math.max(
    10,
    Math.min(recommendedDailyMax, Math.floor(recommendedDailyMax * 0.6), primaryLane.remainingToday || recommendedDailyMax)
  );

  const warnings: string[] = [];
  const recommendations: string[] = [];

  if (primaryLane.warmupStage !== "week_3_plus" && primaryLane.warmupStage !== "none") {
    recommendations.push(`Stay near ${recommendedDailyMax} sends/day until warmup stage matures.`);
  }

  if (recommendedDailyMax < effectiveDailyCap) {
    warnings.push(`Inbox warmup caps today at ${recommendedDailyMax} sends (below account ramp of ${effectiveDailyCap}).`);
  }

  if (input.accountAgeDays < 14) {
    recommendations.push("Account volume ramp is still active — increase sends gradually over two weeks.");
  }

  return {
    stage: primaryLane.warmupStage,
    stageLabel: getWarmupStageLabel(primaryLane.warmupStage),
    recommendedDailyMax,
    accountRampPercent,
    effectiveDailyCap,
    safeLaunchMax,
    warnings,
    recommendations
  };
}

export function getAccountWarmupCap(plan: Plan, accountAgeDays: number) {
  return getWarmupCapForInbox(plan, new Date(Date.now() - accountAgeDays * 24 * 60 * 60 * 1000));
}
