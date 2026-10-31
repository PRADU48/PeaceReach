import { startOfUtcDay } from "@/lib/date";
import { planSupportsFeature } from "@/lib/plan-limits";
import type { Plan } from "@/lib/plans";

export type AbVariantKey = "A" | "B";

export type CampaignAbTestInput = {
  name: string;
  hypothesis: string;
  subjectA: string;
  subjectB: string;
  bodyA: string;
  bodyB: string;
};

export type CampaignAbTestConfig = CampaignAbTestInput & {
  enabled: boolean;
};

export type WarmupLane = {
  fromEmail: string;
  connectedAt: Date;
  ageInDays: number;
  dailyCap: number;
  usedToday: number;
  remainingToday: number;
  warmupStage: "none" | "days_1_3" | "days_4_7" | "week_2" | "week_3_plus";
};

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function pickAbVariant(recipientId: string, seed = ""): AbVariantKey {
  return hashString(`${seed}:${recipientId}`) % 2 === 0 ? "A" : "B";
}

export function getVariantContent(
  abTest: CampaignAbTestConfig | null | undefined,
  recipientId: string,
  fallback: { subject: string; message: string },
  seed = ""
) {
  if (!abTest?.enabled) {
    return {
      variant: null as AbVariantKey | null,
      subject: fallback.subject,
      message: fallback.message
    };
  }

  const variant = pickAbVariant(recipientId, seed);
  return variant === "A"
    ? { variant, subject: abTest.subjectA, message: abTest.bodyA }
    : { variant, subject: abTest.subjectB, message: abTest.bodyB };
}

export function getWarmupCapForInbox(plan: Plan, connectedAt: Date | string | null | undefined, now = new Date()) {
  if (!planSupportsFeature(plan, "warmup")) {
    return {
      dailyCap: plan.limits.emails_per_day,
      ageInDays: 999,
      warmupStage: "none" as const
    };
  }

  const connectedDate = connectedAt ? new Date(connectedAt) : now;
  const start = startOfUtcDay(connectedDate);
  const today = startOfUtcDay(now);
  const ageInDays = Math.max(0, Math.floor((today.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)));

  if (ageInDays < 3) {
    return { dailyCap: Math.min(plan.limits.emails_per_day, 40), ageInDays, warmupStage: "days_1_3" as const };
  }

  if (ageInDays < 7) {
    return { dailyCap: Math.min(plan.limits.emails_per_day, 75), ageInDays, warmupStage: "days_4_7" as const };
  }

  if (ageInDays < 14) {
    return { dailyCap: Math.min(plan.limits.emails_per_day, 125), ageInDays, warmupStage: "week_2" as const };
  }

  return {
    dailyCap: plan.limits.emails_per_day,
    ageInDays,
    warmupStage: "week_3_plus" as const
  };
}

export function buildWarmupLane(
  plan: Plan,
  input: {
    fromEmail: string;
    connectedAt: Date | string | null | undefined;
    usedToday: number;
  },
  now = new Date()
): WarmupLane {
  const connectedDate = input.connectedAt ? new Date(input.connectedAt) : now;
  const cap = getWarmupCapForInbox(plan, connectedDate, now);
  const remainingToday = Math.max(0, cap.dailyCap - input.usedToday);

  return {
    fromEmail: input.fromEmail,
    connectedAt: connectedDate,
    ageInDays: cap.ageInDays,
    dailyCap: cap.dailyCap,
    usedToday: input.usedToday,
    remainingToday,
    warmupStage: cap.warmupStage
  };
}

export function getWarmupWarnings(plan: Plan, lanes: WarmupLane[], recipientCount: number) {
  if (!planSupportsFeature(plan, "warmup")) {
    return [];
  }

  const warnings: string[] = [];
  const totalRemaining = lanes.reduce((sum, lane) => sum + lane.remainingToday, 0);

  if (lanes.length === 0) {
    warnings.push("Warmup is available on this plan, but no inbox is connected yet.");
    return warnings;
  }

  if (totalRemaining < recipientCount) {
    warnings.push(
      `Connected inbox warmup capacity only covers about ${totalRemaining} more sends today, below this campaign's ${recipientCount} recipients.`
    );
  }

  const freshLanes = lanes.filter((lane) => lane.warmupStage !== "week_3_plus");
  if (freshLanes.length > 0) {
    warnings.push(
      `${freshLanes.length} connected inbox${freshLanes.length === 1 ? " is" : "es are"} still warming up. Keep volume gradual until those lanes mature.`
    );
  }

  return warnings;
}

