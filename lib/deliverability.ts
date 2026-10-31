import { startOfUtcDay } from "@/lib/date";
import { countSentEmailLogsForUser } from "@/lib/local-store";
type DeliverabilityRiskTrigger = {
  code: string;
  message: string;
  points: number;
};
import {
  addSuppressionEntry,
  bulkImportSuppressions,
  consumeUnsubscribeToken,
  countSuppressionsForUser,
  createUnsubscribeToken,
  findEmailLogByProviderId,
  findEmailLogByRecipientEmail,
  get7DayDeliveryTrends,
  getDeliveryMetricsSince,
  getOrCreateSenderReputation,
  getRunningCampaignIdsForUser,
  getUserAccountAgeDays,
  isEmailSuppressed,
  pauseCampaign,
  updateEmailLogDelivery,
  updateSenderReputation,
  type DailyDeliveryMetric,
  type DeliveryStatus,
  type SuppressionReason
} from "@/lib/deliverability-store";
import { siteUrl } from "@/lib/site";

export const HARD_BOUNCE_PATTERNS =
  /user unknown|mailbox unavailable|550|5\.1\.1|5\.0\.0|invalid recipient|domain not found|does not exist|no such user|recipient rejected|address rejected/i;

export const SOFT_BOUNCE_PATTERNS =
  /mailbox full|452|4\.2\.2|temporarily|try again|greylist|rate limit|too many connections/i;

export const COMPLAINT_PATTERNS = /complaint|abuse report|spam report|fbl|feedback loop|marked as spam/i;

export const BOUNCE_RATE_PAUSE_THRESHOLD = 0.08;
export const BOUNCE_RATE_WARNING_THRESHOLD = 0.05;
export const COMPLAINT_RATE_WARNING_THRESHOLD = 0.002;
export const SOFT_BOUNCE_SUPPRESS_THRESHOLD = 3;

const RAMP_SCHEDULE = [
  { maxDays: 3, factor: 0.25 },
  { maxDays: 7, factor: 0.5 },
  { maxDays: 14, factor: 0.75 },
  { maxDays: Infinity, factor: 1 }
];

const NEW_ACCOUNT_ABSOLUTE_CAP = 50;
const SPIKE_LAUNCH_MULTIPLIER = 2;
const SPIKE_ABSOLUTE_RECIPIENTS = 400;

export type BounceClassification = {
  kind: "hard" | "soft" | "complaint" | "unknown";
};

export type DeliverabilityOverview = {
  bounceRate: number;
  complaintRate: number;
  suppressionCount: number;
  dailySendLimit: number;
  effectiveDailyCap: number;
  sentToday: number;
  riskLevel: "low" | "medium" | "high";
  campaignsPaused: boolean;
  campaignsPausedReason: string | null;
  sendingDomain: string | null;
  accountAgeDays: number;
  warmupStage?: string | undefined;
  warmupStageLabel?: string | undefined;
  recommendedDailyMax?: number | undefined;
  safeLaunchMax?: number | undefined;
  trialActive?: boolean | undefined;
  trialSendLimit?: number | null | undefined;
  warnings: string[];
  recommendations: string[];
  dailyTelemetry: DailyDeliveryMetric[];
  disclaimer: string;
};

export function normalizeRecipientEmail(email: string) {
  return email.trim().toLowerCase();
}

export function classifyDeliveryError(error: string | null | undefined): BounceClassification {
  const text = String(error || "");
  if (COMPLAINT_PATTERNS.test(text)) {
    return { kind: "complaint" };
  }
  if (HARD_BOUNCE_PATTERNS.test(text)) {
    return { kind: "hard" };
  }
  if (SOFT_BOUNCE_PATTERNS.test(text)) {
    return { kind: "soft" };
  }
  return { kind: "unknown" };
}

export function getVolumeRampFactor(accountAgeDays: number) {
  for (const tier of RAMP_SCHEDULE) {
    if (accountAgeDays <= tier.maxDays) {
      return tier.factor;
    }
  }
  return 1;
}

export function getEffectiveDailyCap(
  planDailyLimit: number,
  accountAgeDays: number,
  complianceOverride?: number | null,
  trialLimit?: number | null
) {
  const ramped = Math.max(10, Math.floor(planDailyLimit * getVolumeRampFactor(accountAgeDays)));
  const newAccountCap = accountAgeDays < 15 ? Math.min(ramped, NEW_ACCOUNT_ABSOLUTE_CAP) : ramped;
  let capped = Math.min(planDailyLimit, newAccountCap);

  if (complianceOverride !== null && complianceOverride !== undefined) {
    capped = Math.min(capped, complianceOverride);
  }

  if (trialLimit !== null && trialLimit !== undefined) {
    capped = Math.min(capped, trialLimit);
  }

  return capped;
}

export function buildUnsubscribeUrl(token: string) {
  return `${siteUrl}/api/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function injectUnsubscribeFooter(message: string, unsubscribeUrl: string) {
  const footer = `\n\n---\nIf you no longer want emails from this sender, unsubscribe here:\n${unsubscribeUrl}`;
  if (message.includes(unsubscribeUrl)) {
    return message;
  }
  return `${message.trim()}${footer}`;
}

export async function ensureUnsubscribeContent(userId: string, email: string, message: string) {
  const token = await createUnsubscribeToken(userId, email);
  const url = buildUnsubscribeUrl(token);
  return {
    message: injectUnsubscribeFooter(message, url),
    unsubscribeUrl: url
  };
}

export async function processUnsubscribeByToken(token: string) {
  const payload = await consumeUnsubscribeToken(token);
  if (!payload) {
    return { ok: false as const, reason: "invalid_or_expired" };
  }

  await addSuppressionEntry({
    userId: payload.userId,
    email: payload.email,
    reason: "unsubscribe",
    source: "unsubscribe_link"
  });

  return { ok: true as const, email: payload.email };
}

export async function enforceSuppressionBeforeSend(userId: string, email: string) {
  return isEmailSuppressed(userId, email);
}

export { bulkImportSuppressions, countSuppressionsForUser, isEmailSuppressed };

export function detectLaunchSpike(input: {
  recipientCount: number;
  sentToday: number;
  planDailyLimit: number;
  accountAgeDays: number;
}): { blocked: boolean; reason: string | null } {
  if (input.accountAgeDays < 7 && input.recipientCount > SPIKE_ABSOLUTE_RECIPIENTS) {
    return {
      blocked: true,
      reason: `New accounts cannot launch more than ${SPIKE_ABSOLUTE_RECIPIENTS} recipients at once. Split into smaller batches.`
    };
  }

  const baseline = Math.max(20, Math.round(input.planDailyLimit * 0.3), input.sentToday);
  if (input.recipientCount > baseline * SPIKE_LAUNCH_MULTIPLIER) {
    return {
      blocked: true,
      reason: "This launch is unusually large compared to your recent sending pattern. Increase volume gradually."
    };
  }

  return { blocked: false, reason: null };
}

export async function recordSendFailureDeliverability(input: {
  userId: string;
  campaignId: string;
  email: string;
  error: string;
  logId?: string;
}) {
  const classification = classifyDeliveryError(input.error);
  const email = normalizeRecipientEmail(input.email);

  if (classification.kind === "complaint") {
    await addSuppressionEntry({
      userId: input.userId,
      email,
      reason: "complaint",
      source: "auto",
      campaignId: input.campaignId
    });

    if (input.logId) {
      await updateEmailLogDelivery(input.logId, {
        deliveryStatus: "complained",
        deliveryReason: input.error
      });
    }

    await handleReputationAfterEvent(input.userId, input.campaignId);
    return;
  }

  if (classification.kind === "hard") {
    await addSuppressionEntry({
      userId: input.userId,
      email,
      reason: "hard_bounce",
      source: "auto",
      campaignId: input.campaignId
    });

    if (input.logId) {
      await updateEmailLogDelivery(input.logId, {
        deliveryStatus: "bounced",
        bounceType: "hard",
        deliveryReason: input.error
      });
    }

    await handleReputationAfterEvent(input.userId, input.campaignId);
    return;
  }

  if (classification.kind === "soft") {
    const reputation = await getOrCreateSenderReputation(input.userId);
    const nextFlags = (reputation?.softBounceFlags || 0) + 1;

    await updateSenderReputation(input.userId, { softBounceFlags: nextFlags });

    if (nextFlags >= SOFT_BOUNCE_SUPPRESS_THRESHOLD) {
      await addSuppressionEntry({
        userId: input.userId,
        email,
        reason: "soft_bounce",
        source: "auto",
        campaignId: input.campaignId
      });
    }

    if (input.logId) {
      await updateEmailLogDelivery(input.logId, {
        deliveryStatus: "bounced",
        bounceType: "soft",
        deliveryReason: input.error
      });
    }

    await handleReputationAfterEvent(input.userId, input.campaignId);
  }
}

async function handleReputationAfterEvent(userId: string, campaignId: string) {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24);
  const metrics = await getDeliveryMetricsSince(userId, since);
  const total = Math.max(1, metrics.sent + metrics.bounced);
  const bounceRate = metrics.bounced / total;
  const complaintRate = metrics.complained / total;

  if (bounceRate >= BOUNCE_RATE_PAUSE_THRESHOLD || complaintRate >= COMPLAINT_RATE_WARNING_THRESHOLD * 5) {
    await updateSenderReputation(userId, {
      campaignsPausedAt: new Date().toISOString(),
      campaignsPausedReason:
        bounceRate >= BOUNCE_RATE_PAUSE_THRESHOLD
          ? `Daily bounce rate (${Math.round(bounceRate * 100)}%) exceeded safe limits.`
          : "Complaint signals exceeded safe limits.",
      lastBounceRateCheckAt: new Date().toISOString()
    });
    await pauseCampaign(campaignId, "Paused automatically due to deliverability thresholds.");
    
    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("campaign_paused", userId, { campaignId, reason: "deliverability_threshold_exceeded" });
    
    return;
  }

  if (bounceRate >= BOUNCE_RATE_WARNING_THRESHOLD) {
    await updateSenderReputation(userId, {
      lastBounceRateCheckAt: new Date().toISOString()
    });
  }
}

export async function runDailyBounceRateCheck(userId: string) {
  const since = startOfUtcDay();
  const metrics = await getDeliveryMetricsSince(userId, since);
  const total = metrics.sent + metrics.bounced;

  if (total < 20) {
    return { paused: false, bounceRate: 0 };
  }

  const bounceRate = metrics.bounced / total;

  if (bounceRate >= BOUNCE_RATE_PAUSE_THRESHOLD) {
    const running = await getRunningCampaignIdsForUser(userId);
    const reason = `Daily bounce rate (${Math.round(bounceRate * 100)}%) exceeded the ${Math.round(BOUNCE_RATE_PAUSE_THRESHOLD * 100)}% safety threshold.`;

    await updateSenderReputation(userId, {
      campaignsPausedAt: new Date().toISOString(),
      campaignsPausedReason: reason,
      lastBounceRateCheckAt: new Date().toISOString()
    });

    for (const campaignId of running) {
      await pauseCampaign(campaignId, reason);
    }

    return { paused: true, bounceRate };
  }

  await updateSenderReputation(userId, {
    lastBounceRateCheckAt: new Date().toISOString()
  });

  return { paused: false, bounceRate };
}

export async function trackSendingDomain(userId: string, fromEmail: string) {
  const domain = fromEmail.split("@")[1]?.toLowerCase() || null;
  if (!domain) {
    return;
  }

  const reputation = await getOrCreateSenderReputation(userId);
  if (reputation?.sendingDomain === domain) {
    return;
  }

  await updateSenderReputation(userId, { sendingDomain: domain });
}

export type WebhookDeliveryEvent = {
  event: "bounce" | "complaint" | "delivered";
  email: string;
  userId?: string | undefined;
  providerId?: string | undefined;
  bounceType?: "hard" | "soft" | undefined;
  reason?: string | undefined;
};

export async function handleDeliveryWebhook(event: WebhookDeliveryEvent) {
  const log =
    (event.providerId ? await findEmailLogByProviderId(event.providerId) : null) ||
    (event.userId ? await findEmailLogByRecipientEmail(event.userId, event.email) : null);

  if (!log && !event.userId) {
    return { ok: false, error: "Could not match delivery event to a send log." };
  }

  const userId = String(log?.userId || event.userId);
  const email = normalizeRecipientEmail(event.email);
  const campaignId = log?.campaignId ? String(log.campaignId) : null;
  const logId = log?.id ? String(log.id) : undefined;

  if (event.event === "delivered" && logId) {
    await updateEmailLogDelivery(logId, { deliveryStatus: "delivered" });
    return { ok: true, action: "marked_delivered" };
  }

  if (event.event === "complaint") {
    await addSuppressionEntry({
      userId,
      email,
      reason: "complaint",
      source: "webhook",
      campaignId
    });
    if (logId) {
      await updateEmailLogDelivery(logId, {
        deliveryStatus: "complained",
        deliveryReason: event.reason || "complaint"
      });
    }
    if (campaignId) {
      await handleReputationAfterEvent(userId, campaignId);
    }
    return { ok: true, action: "suppressed_complaint" };
  }

  if (event.event === "bounce") {
    const bounceType =
      event.bounceType || (event.reason && HARD_BOUNCE_PATTERNS.test(event.reason) ? "hard" : "soft");

    if (bounceType === "hard") {
      await addSuppressionEntry({
        userId,
        email,
        reason: "hard_bounce",
        source: "webhook",
        campaignId
      });
    } else {
      const reputation = await getOrCreateSenderReputation(userId);
      const nextFlags = (reputation?.softBounceFlags || 0) + 1;
      await updateSenderReputation(userId, { softBounceFlags: nextFlags });
      if (nextFlags >= SOFT_BOUNCE_SUPPRESS_THRESHOLD) {
        await addSuppressionEntry({
          userId,
          email,
          reason: "soft_bounce",
          source: "webhook",
          campaignId
        });
      }
    }

    if (logId) {
      await updateEmailLogDelivery(logId, {
        deliveryStatus: "bounced",
        bounceType,
        deliveryReason: event.reason || "bounce"
      });
    }

    if (campaignId) {
      await handleReputationAfterEvent(userId, campaignId);
    }

    return { ok: true, action: bounceType === "hard" ? "suppressed_hard_bounce" : "recorded_soft_bounce" };
  }

  return { ok: false, error: "Unsupported event type." };
}

export function buildDeliverabilityRiskTriggers(input: {
  bounceRate: number;
  complaintRate: number;
  campaignsPaused: boolean;
}): DeliverabilityRiskTrigger[] {
  const triggers: DeliverabilityRiskTrigger[] = [];

  if (input.campaignsPaused) {
    triggers.push({
      code: "deliverability_campaigns_paused",
      message: "Campaigns were paused automatically because bounce or complaint thresholds were exceeded.",
      points: 30
    });
  }

  if (input.bounceRate >= BOUNCE_RATE_PAUSE_THRESHOLD) {
    triggers.push({
      code: "deliverability_high_bounce_rate",
      message: "Recent bounce rate is above safe sending limits.",
      points: 35
    });
  } else if (input.bounceRate >= BOUNCE_RATE_WARNING_THRESHOLD) {
    triggers.push({
      code: "deliverability_bounce_warning",
      message: "Bounce rate is trending high. List quality or domain health may need attention.",
      points: 18
    });
  }

  if (input.complaintRate >= COMPLAINT_RATE_WARNING_THRESHOLD) {
    triggers.push({
      code: "deliverability_complaint_signal",
      message: "Complaint-related delivery feedback was detected recently.",
      points: 28
    });
  }

  return triggers;
}

export async function getDeliverabilityOverview(input: {
  userId: string;
  planDailyLimit: number;
  complianceSendLimitOverride?: number | null;
  trialLimit?: number | null;
  warmup?: {
    stageLabel: string;
    recommendedDailyMax: number;
    safeLaunchMax: number;
    warnings: string[];
    recommendations: string[];
  };
}): Promise<DeliverabilityOverview> {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 7);
  const [metrics, suppressionCount, reputation, accountAgeDays, sentToday, dailyTelemetry] = await Promise.all([
    getDeliveryMetricsSince(input.userId, since),
    countSuppressionsForUser(input.userId),
    getOrCreateSenderReputation(input.userId),
    getUserAccountAgeDays(input.userId),
    countSentEmailLogsForUser(input.userId, startOfUtcDay()),
    get7DayDeliveryTrends(input.userId)
  ]);

  const total = Math.max(1, metrics.sent + metrics.bounced);
  const bounceRate = metrics.bounced / total;
  const complaintRate = metrics.complained / total;
  const effectiveDailyCap = getEffectiveDailyCap(
    input.planDailyLimit,
    accountAgeDays,
    input.complianceSendLimitOverride,
    input.trialLimit
  );

  const warnings: string[] = [...(input.warmup?.warnings || [])];
  const recommendations: string[] = [...(input.warmup?.recommendations || [])];

  if (bounceRate >= BOUNCE_RATE_WARNING_THRESHOLD) {
    warnings.push(`Bounce rate is ${Math.round(bounceRate * 100)}% (warning at ${Math.round(BOUNCE_RATE_WARNING_THRESHOLD * 100)}%).`);
    recommendations.push("Reduce volume and verify list quality before sending more.");
  }

  if (complaintRate >= COMPLAINT_RATE_WARNING_THRESHOLD) {
    warnings.push("Complaint signals detected in recent sends.");
    recommendations.push("Review message relevance and ensure clear opt-out language.");
  }

  if (sentToday >= effectiveDailyCap * 0.85) {
    warnings.push("You are approaching your effective daily send cap.");
    recommendations.push("Spread remaining sends across the day to protect domain reputation.");
  }

  if (accountAgeDays < 14) {
    recommendations.push("New accounts have ramped daily limits. Increase volume gradually over 2 weeks.");
  }

  if (!reputation?.sendingDomain) {
    recommendations.push("Connect and verify your sending domain in SMTP settings.");
  } else if (reputation.sendingDomain.includes("gmail.com") || reputation.sendingDomain.includes("yahoo.")) {
    warnings.push("Sending from a free mailbox domain can hurt deliverability for cold outreach.");
    recommendations.push("Use a business domain with SPF/DKIM configured on your SMTP provider.");
  }

  if (suppressionCount > 50) {
    recommendations.push("Review your suppression list before importing new contacts.");
  }

  let riskLevel: DeliverabilityOverview["riskLevel"] = "low";
  if (reputation?.campaignsPausedAt || bounceRate >= BOUNCE_RATE_PAUSE_THRESHOLD) {
    riskLevel = "high";
  } else if (bounceRate >= BOUNCE_RATE_WARNING_THRESHOLD || complaintRate >= COMPLAINT_RATE_WARNING_THRESHOLD) {
    riskLevel = "medium";
  }

  if (input.trialLimit) {
    recommendations.push(`Trial accounts are limited to ${input.trialLimit} sends per day until you upgrade.`);
  }

  return {
    bounceRate,
    complaintRate,
    suppressionCount,
    dailySendLimit: input.planDailyLimit,
    effectiveDailyCap,
    sentToday,
    riskLevel,
    campaignsPaused: Boolean(reputation?.campaignsPausedAt),
    campaignsPausedReason: reputation?.campaignsPausedReason || null,
    sendingDomain: reputation?.sendingDomain || null,
    accountAgeDays,
    warmupStageLabel: input.warmup?.stageLabel,
    recommendedDailyMax: input.warmup?.recommendedDailyMax ?? effectiveDailyCap,
    safeLaunchMax: input.warmup?.safeLaunchMax,
    trialActive: input.trialLimit != null,
    trialSendLimit: input.trialLimit ?? null,
    warnings,
    recommendations,
    dailyTelemetry,
    disclaimer:
      "These metrics reflect send outcomes and provider feedback we receive. They do not guarantee inbox placement."
  };
}

export { getUserAccountAgeDays };

export async function assertCampaignsNotPaused(userId: string) {
  const reputation = await getOrCreateSenderReputation(userId);
  if (reputation?.campaignsPausedAt) {
    return {
      blocked: true,
      reason:
        reputation.campaignsPausedReason ||
        "Campaigns are paused due to deliverability thresholds. Contact support if you need help."
    };
  }
  return { blocked: false, reason: null };
}

export async function getDeliverabilityMetricsForCompliance(userId: string) {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 7);
  const metrics = await getDeliveryMetricsSince(userId, since);
  const total = Math.max(1, metrics.sent + metrics.bounced);
  const reputation = await getOrCreateSenderReputation(userId);

  return {
    bounceRate: metrics.bounced / total,
    complaintRate: metrics.complained / total,
    campaignsPaused: Boolean(reputation?.campaignsPausedAt)
  };
}

// Re-export delivery status type for consumers
export type { DeliveryStatus, SuppressionReason };
