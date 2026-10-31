import { withApiErrorHandling } from "@/lib/error-core";
// Campaign Management: Create new outreach campaign
import { z } from "zod";
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { parseRecipientsWithValidation } from "@/lib/recipients";
import { getSpamSafety } from "@/lib/spam-safety";
import { launchCampaignQueue, processDueQueueForUser } from "@/lib/campaign-queue";
import { startOfUtcDay, startOfUtcMonth } from "@/lib/date";
import {
  countActiveCampaignsForUser,
  countSentEmailLogsForUser,
  createCampaignForUser
} from "@/lib/local-store";
import { isPrivilegedDevEmail } from "@/lib/dev-access";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { buildWarmupLane, getWarmupWarnings } from "@/lib/campaign-runtime";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getWarmupUsageToday } from "@/lib/warmup-store";
import { saveCampaignFeatureConfig } from "@/lib/campaign-feature-store";
import {
  applyAssessment,
  assessSendRisk,
  buildComplianceApiError,
  getComplianceFingerprint,
  getComplianceOverview
} from "@/lib/compliance";
import { getClientIp } from "@/lib/rate-limit";
import { enforceCsrfProtection } from "@/lib/security";
import { logger } from "@/lib/logger";
import { getRequestContext } from "@/lib/request-context";
import { isTimezoneValidationError } from "@/lib/timezone";

const abTestSchema = z.object({
  enabled: z.boolean().default(false),
  name: z.string().min(2).max(80),
  hypothesis: z.string().min(10).max(240),
  subjectA: z.string().min(3).max(160),
  subjectB: z.string().min(3).max(160),
  bodyA: z.string().min(10).max(6000),
  bodyB: z.string().min(10).max(6000)
});

const followUpSchema = z.object({
  delayDays: z.number().int().min(1).max(14),
  subject: z.string().min(3).max(160),
  message: z.string().min(10).max(6000)
});

const createCampaignSchema = z.object({
  name: z.string().min(2).max(80),
  subject: z.string().min(3).max(160),
  message: z.string().min(10).max(6000),
  recipientsRaw: z.string().min(3).max(300000),
  scheduledAt: z.string().optional(),
  followUps: z.array(followUpSchema).max(4).optional().default([]),
  abTest: abTestSchema.optional(),
  launch: z.boolean().optional().default(true),
  acknowledgeWarnings: z.boolean().optional().default(false)
});

function mergeWarnings(...warningSets: string[][]) {
  return Array.from(new Set(warningSets.flat().filter(Boolean)));
}

type CampaignCreateErrorCode =
  | "ACCOUNT_LOCKED"
  | "COMPLIANCE_BLOCKED"
  | "COMPLIANCE_REVIEW_REQUIRED"
  | "EMAIL_VERIFICATION_REQUIRED"
  | "PLAN_LIMIT_EXCEEDED"
  | "PLAN_REQUIRED"
  | "SEND_LIMIT_RESTRICTED";

function buildStructuredError(
  code: CampaignCreateErrorCode,
  message: string,
  requestId: string,
  retryable = false,
  extras?: Record<string, unknown>
) {
  return {
    success: false,
    error: {
      code,
      message,
      retryable,
      requestId
    },
    ...(extras || {})
  };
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
  const userId = user.id;
  const requestContext = getRequestContext(request);
  const plan = getPlanById(user.currentPlanId);
  if (!plan) {
    return NextResponse.json(
      buildStructuredError("PLAN_REQUIRED", "An active plan is required.", requestContext.correlationId),
      { status: 403 }
    );
  }
  const planLimits = getPlanUsageLimits(plan);

  try {
    const ip = getClientIp(request);
    const fingerprint = getComplianceFingerprint(request);
    const body = await request.json();
    const parsed = createCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid campaign input" }, { status: 400 });
    }

    const data = parsed.data;
    if (data.abTest && !plan.capabilities.abTesting) {
      return NextResponse.json(
        { error: "A/B testing is not included in the Lite plan. Upgrade to Starter." },
        { status: 403 }
      );
    }

    if (data.followUps.length > planLimits.maxFollowUps) {
      return NextResponse.json(
        {
          error: `${plan.name} supports up to ${planLimits.maxFollowUps} follow-up steps per campaign.`
        },
        { status: 400 }
      );
    }

    if (data.launch && planLimits.activeCampaignLimit !== null) {
      let activeCampaigns = 0;
      try {
        activeCampaigns = await countActiveCampaignsForUser(userId);
      } catch (err) {
        logger.warn("campaign.create.active_campaigns_fallback", {
          userId,
          error: err instanceof Error ? err.message : String(err)
        });
      }
      if (activeCampaigns >= planLimits.activeCampaignLimit) {
        return NextResponse.json(
          {
            error: "Lite allows 1 active campaign. Upgrade to Starter for unlimited campaigns."
          },
          { status: 400 }
        );
      }
    }

    const parsedRecipients = parseRecipientsWithValidation(data.recipientsRaw);
    const recipients = parsedRecipients.recipients;
    const currentCompliance = await getComplianceOverview(user.id);
    const existingError = buildComplianceApiError(currentCompliance);
    if (existingError) {
      return NextResponse.json(
        buildStructuredError(
          (existingError.code as CampaignCreateErrorCode) || "COMPLIANCE_BLOCKED",
          existingError.error || "Campaign launch is blocked by compliance checks.",
          requestContext.correlationId,
          false,
          { compliance: existingError.compliance }
        ),
        { status: existingError.code === "ACCOUNT_LOCKED" ? 423 : 403 }
      );
    }

    if (parsedRecipients.invalidRows > 0) {
      return NextResponse.json(
        { error: `Found ${parsedRecipients.invalidRows} invalid recipient row(s). Fix CSV and retry.` },
        { status: 400 }
      );
    }

    if (recipients.length === 0) {
      return NextResponse.json({ error: "No valid recipients found" }, { status: 400 });
    }

    if (recipients.length > planLimits.maxRecipientsPerCampaign) {
      return NextResponse.json(
        {
          error: `${plan.name} supports up to ${planLimits.maxRecipientsPerCampaign.toLocaleString()} recipients per campaign.`
        },
        { status: 400 }
      );
    }

    const assessment = await assessSendRisk({
      userId,
      email: user.email,
      ip,
      fingerprint,
      recipientCount: recipients.length,
      dailyLimit: planLimits.dailyLimit
    });
    logger.info("campaign.create.compliance_assessment_start", {
      userId,
      correlationId: requestContext.correlationId
    });
    const complianceProfile = await applyAssessment({
      userId,
      email: user.email,
      assessment,
      eventType: "campaign_launch_attempt",
      ip,
      fingerprint,
      metadata: {
        draftCampaignName: data.name,
        recipientCount: recipients.length
      }
    });
    logger.info("campaign.create.compliance_assessment_saved", {
      userId,
      complianceUserId: complianceProfile.userId,
      correlationId: requestContext.correlationId
    });
    const compliance = await getComplianceOverview(complianceProfile.userId);
    const complianceError = buildComplianceApiError(compliance);
    if (complianceError) {
      return NextResponse.json(
        buildStructuredError(
          (complianceError.code as CampaignCreateErrorCode) || "COMPLIANCE_BLOCKED",
          complianceError.error || "Campaign launch is blocked by compliance checks.",
          requestContext.correlationId,
          false,
          { compliance: complianceError.compliance }
        ),
        { status: complianceError.code === "ACCOUNT_LOCKED" ? 423 : 403 }
      );
    }
    if (
      compliance?.sendLimitOverride !== null &&
      compliance?.sendLimitOverride !== undefined &&
      recipients.length > compliance.sendLimitOverride
    ) {
      return NextResponse.json(
        buildStructuredError(
          "SEND_LIMIT_RESTRICTED",
          `This account is temporarily limited to ${compliance.sendLimitOverride} recipients per launch while verification is pending.`,
          requestContext.correlationId,
          false,
          { compliance }
        ),
        { status: 403 }
      );
    }

    let scheduledAt: Date | null = null;
    if (data.scheduledAt) {
      const date = new Date(data.scheduledAt);
      if (Number.isNaN(date.getTime())) {
        return NextResponse.json({ error: "Invalid scheduled date" }, { status: 400 });
      }
      scheduledAt = date;
    }

    const [sentToday, sentMonth, smtpAccounts] = await Promise.all([
      countSentEmailLogsForUser(userId, startOfUtcDay()),
      countSentEmailLogsForUser(userId, startOfUtcMonth()),
      listSmtpAccountsByUserId(userId)
    ]);

    const baseSafety = getSpamSafety({
      recipientCount: recipients.length,
      dailyLimit: planLimits.dailyLimit,
      monthlyLimit: planLimits.monthlyLimit,
      delayEnabled: true,
      subject: data.subject,
      message: data.message,
      sentToday,
      sentMonth
    });
    const variantASafety = data.abTest
      ? getSpamSafety({
          recipientCount: recipients.length,
          dailyLimit: planLimits.dailyLimit,
          monthlyLimit: planLimits.monthlyLimit,
          delayEnabled: true,
          subject: data.abTest.subjectA,
          message: data.abTest.bodyA,
          sentToday,
          sentMonth
        })
      : null;
    const variantBSafety = data.abTest
      ? getSpamSafety({
          recipientCount: recipients.length,
          dailyLimit: planLimits.dailyLimit,
          monthlyLimit: planLimits.monthlyLimit,
          delayEnabled: true,
          subject: data.abTest.subjectB,
          message: data.abTest.bodyB,
          sentToday,
          sentMonth
        })
      : null;
    const warmupUsage = await getWarmupUsageToday(
      userId,
      smtpAccounts.map((account) => account.fromEmail)
    );
    const warmupLanes = smtpAccounts.map((account) =>
      buildWarmupLane(plan, {
        fromEmail: account.fromEmail,
        connectedAt: account.createdAt ?? account.updatedAt ?? null,
        usedToday: warmupUsage.get(account.fromEmail.trim().toLowerCase()) || 0
      })
    );
    const strongerAlerts = plan.capabilities.warmup ? getWarmupWarnings(plan, warmupLanes, recipients.length) : [];
    if (plan.capabilities.inboxRotation && smtpAccounts.length < 2 && recipients.length > Math.floor(planLimits.dailyLimit * 0.5)) {
      strongerAlerts.push("Starter rotation works best with two connected inboxes once campaigns move beyond half of your daily limit.");
    }

    if (parsedRecipients.duplicateRows > 0) {
      strongerAlerts.push(`${parsedRecipients.duplicateRows} duplicate row(s) were ignored automatically.`);
    }
    const safetyWarnings = mergeWarnings(
      baseSafety.warnings,
      variantASafety?.warnings || [],
      variantBSafety?.warnings || [],
      strongerAlerts
    );
    const safety = {
      score: Math.max(0, 100 - safetyWarnings.length * 12),
      warnings: safetyWarnings
    };

    const isPrivilegedDev = process.env.NODE_ENV !== "production" && isPrivilegedDevEmail(user.email);
    if (safety.warnings.length > 0 && !data.acknowledgeWarnings && !isPrivilegedDev) {
      return NextResponse.json(
        {
          error: "Review safety warnings before launch.",
          safety,
          code: "SAFETY_WARNINGS"
        },
        { status: 409 }
      );
    }

    // If DB/network flakiness causes transient failures, retry the create once.
    async function attemptCreate(retries = 1) {
      try {
        const result = await createCampaignForUser(userId, {
          name: data.name,
          subject: data.subject,
          message: data.message,
          scheduledAt,
          recipients: recipients.map((recipient) => ({
            email: recipient.email,
            name: recipient.name ?? null,
            company: recipient.company ?? null
          })),
          followUps: data.followUps.map((followUp, index) => ({
            step: index + 2,
            delayDays: followUp.delayDays,
            subject: followUp.subject,
            message: followUp.message
          }))
        });

        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const transient = /Can't reach database server|ECONNREFUSED|P1001|P2021|P2025/i.test(msg);
        if (transient && retries > 0) {
          logger.warn("campaign.create.retrying_transient_db_error", {
            retriesRemaining: retries,
            message: msg,
            userId
          });
          await new Promise((resolve) => setTimeout(resolve, 1000));
          return attemptCreate(retries - 1);
        }
        throw err;
      }
    }

    const finalCampaign = await attemptCreate();
    if (!finalCampaign) {
      throw new Error("Campaign creation failed unexpectedly.");
    }
    await saveCampaignFeatureConfig((finalCampaign as any).id, {
      abTest: data.abTest ? { ...data.abTest, enabled: true } : null
    });

    let launchResult: { queued: number; status: string } | null = null;
    if (data.launch) {
      launchResult = await launchCampaignQueue(userId, (finalCampaign as any).id);
      try {
        await processDueQueueForUser(userId, 1);
      } catch (dispatchErr) {
        logger.warn("campaign.create.immediate_dispatch_failed", { error: dispatchErr });
      }
    }

    return NextResponse.json(
      {
        campaignId: (finalCampaign as any).id,
        recipients: recipients.length,
        safety,
        compliance,
        plan: plan.id,
        launchResult
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error("campaign.create.failed", {
      userId: user?.id ?? null,
      error
    });

    const message = error instanceof Error ? error.message : "Failed to create campaign";
    if (isTimezoneValidationError(error)) {
      return NextResponse.json({ error: message, code: "INVALID_TIMEZONE" }, { status: 400 });
    }

    const status =
      /SMTP inbox|Campaign has no recipients|cannot be relaunched|Plan supports up to/i.test(message) ||
      process.env.NODE_ENV !== "production"
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export const POST = withApiErrorHandling(POSTHandler);
