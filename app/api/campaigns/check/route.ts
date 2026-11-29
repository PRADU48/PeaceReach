import { withApiErrorHandling } from "@/lib/error-core";
// Campaign Validation: Spam safety and validation checks
import { z } from "zod";
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { parseRecipientsWithValidation } from "@/lib/recipients";
import { getSpamSafety } from "@/lib/spam-safety";
import { countSentEmailLogsForUser } from "@/lib/local-store";
import { startOfUtcDay, startOfUtcMonth } from "@/lib/date";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { buildWarmupLane, getWarmupWarnings, type CampaignAbTestConfig } from "@/lib/campaign-runtime";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getWarmupUsageToday } from "@/lib/warmup-store";
import { assessSendRisk, getComplianceFingerprint, getComplianceOverview } from "@/lib/compliance";
import { getClientIp } from "@/lib/rate-limit";
import { enforceCsrfProtection } from "@/lib/security";

const abTestSchema = z.object({
  enabled: z.boolean().default(false),
  name: z.string().min(2).max(80),
  hypothesis: z.string().min(10).max(240),
  subjectA: z.string().min(3).max(160),
  subjectB: z.string().min(3).max(160),
  bodyA: z.string().min(10).max(6000),
  bodyB: z.string().min(10).max(6000)
});

const checkSchema = z.object({
  subject: z.string().min(1).max(160),
  message: z.string().min(1).max(6000),
  recipientsRaw: z.string().min(1).max(300000),
  abTest: abTestSchema.optional()
});

function mergeWarnings(...warningSets: string[][]) {
  return Array.from(new Set(warningSets.flat().filter(Boolean)));
}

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

  const body = await request.json();
  const parsed = checkSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const field = firstIssue?.path.join(".") || "field";
    const msg = firstIssue?.message || "Invalid payload";
    return NextResponse.json({ error: `${field}: ${msg}` }, { status: 400 });
  }

  const plan = getPlanById(user.currentPlanId);
  if (!plan) {
    return NextResponse.json({ error: "An active plan is required." }, { status: 403 });
  }
  const limits = getPlanUsageLimits(plan);
  const parsedRecipients = parseRecipientsWithValidation(parsed.data.recipientsRaw);
  const ip = getClientIp(request);
  const fingerprint = getComplianceFingerprint(request);
  const abTest = parsed.data.abTest?.enabled ? (parsed.data.abTest as CampaignAbTestConfig) : null;

  if (abTest && !plan.capabilities.abTesting) {
    return NextResponse.json({ error: `${plan.name} does not include A/B testing.` }, { status: 403 });
  }

  const [sentToday, sentMonth, smtpAccounts] = await Promise.all([
    countSentEmailLogsForUser(user.id, startOfUtcDay()),
    countSentEmailLogsForUser(user.id, startOfUtcMonth()),
    listSmtpAccountsByUserId(user.id)
  ]);

  const baseSafety = getSpamSafety({
    recipientCount: parsedRecipients.recipients.length,
    dailyLimit: limits.dailyLimit,
    monthlyLimit: limits.monthlyLimit,
    delayEnabled: true,
    subject: parsed.data.subject,
    message: parsed.data.message,
    sentToday,
    sentMonth
  });
  const variantASafety = abTest
    ? getSpamSafety({
        recipientCount: parsedRecipients.recipients.length,
        dailyLimit: limits.dailyLimit,
        monthlyLimit: limits.monthlyLimit,
        delayEnabled: true,
        subject: abTest.subjectA,
        message: abTest.bodyA,
        sentToday,
        sentMonth
      })
    : null;
  const variantBSafety = abTest
    ? getSpamSafety({
        recipientCount: parsedRecipients.recipients.length,
        dailyLimit: limits.dailyLimit,
        monthlyLimit: limits.monthlyLimit,
        delayEnabled: true,
        subject: abTest.subjectB,
        message: abTest.bodyB,
        sentToday,
        sentMonth
      })
    : null;

  const warmupUsage = await getWarmupUsageToday(
    user.id,
    smtpAccounts.map((account) => account.fromEmail)
  );
  const warmupLanes = smtpAccounts.map((account) =>
    buildWarmupLane(plan, {
      fromEmail: account.fromEmail,
      connectedAt: account.createdAt ?? account.updatedAt ?? null,
      usedToday: warmupUsage.get(account.fromEmail.trim().toLowerCase()) || 0
    })
  );
  const strongerAlerts = plan.capabilities.warmup
    ? getWarmupWarnings(plan, warmupLanes, parsedRecipients.recipients.length)
    : [];
  if (plan.capabilities.inboxRotation && smtpAccounts.length < 2 && parsedRecipients.recipients.length > Math.floor(limits.dailyLimit * 0.5)) {
    strongerAlerts.push("Starter rotation works best with two connected inboxes once campaigns move beyond half of your daily limit.");
  }

  if (parsedRecipients.recipients.length > limits.maxRecipientsPerCampaign) {
    strongerAlerts.push(`${plan.name} supports up to ${limits.maxRecipientsPerCampaign.toLocaleString()} recipients per campaign.`);
  }

  const warnings = mergeWarnings(
    baseSafety.warnings,
    variantASafety?.warnings || [],
    variantBSafety?.warnings || [],
    strongerAlerts
  );
  const complianceAssessment = await assessSendRisk({
    userId: user.id,
    email: user.email,
    ip,
    fingerprint,
    recipientCount: parsedRecipients.recipients.length,
    dailyLimit: limits.dailyLimit
  });
  const compliance = await getComplianceOverview(user.id);
  for (const trigger of complianceAssessment.triggers) {
    warnings.push(trigger.message);
  }
  const safety = {
    score: Math.max(0, Math.min(baseSafety.score, 100 - warnings.length * 10, 100 - complianceAssessment.score)),
    warnings
  };

  return NextResponse.json({
    recipientCount: parsedRecipients.recipients.length,
    invalidRows: parsedRecipients.invalidRows,
    duplicateRows: parsedRecipients.duplicateRows,
    safety,
    compliance,
    warmupLanes,
    limits: {
      plan: plan.name,
      daily: limits.dailyLimit,
      monthly: limits.monthlyLimit,
      recipientsPerCampaign: limits.maxRecipientsPerCampaign
    }
  });
}

export const POST = withApiErrorHandling(POSTHandler);
