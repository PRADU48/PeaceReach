// Campaign Queue: Email sending queue management

import { randomUUID } from "crypto";
import { dbClient } from "@/lib/drizzle-client";
import { pool } from "@/lib/db";
import { addDays, randomIntBetween, startOfUtcDay, startOfUtcMonth } from "@/lib/date";
import { personalizeContent } from "@/lib/personalization";
import { sendCampaignEmail } from "@/lib/mailer";
import { listSmtpAccountsByUserId, pickSmtpAccountForJob, type SmtpAccountRecord } from "@/lib/smtp-store";
import { countSentEmailLogsForUser, createUsageEventForSend, getUserById, launchCampaignForUser, processDueQueueLocal } from "@/lib/local-store";
import { getPlanById, getPlanUsageLimits, type PlanUsageLimits } from "@/lib/plan-limits";
import { resolveEntitlement } from "@/lib/entitlement-resolver";
import { getCampaignFeatureConfig } from "@/lib/campaign-feature-store";
import { buildWarmupLane, getVariantContent } from "@/lib/campaign-runtime";
import { getWarmupUsageToday, recordWarmupSend } from "@/lib/warmup-store";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import {
  assertCampaignsNotPaused,
  ensureUnsubscribeContent,
  enforceSuppressionBeforeSend,
  getEffectiveDailyCap,
  getUserAccountAgeDays,
  recordSendFailureDeliverability,
  runDailyBounceRateCheck,
  trackSendingDomain
} from "@/lib/deliverability";
import { getComplianceProfile } from "@/lib/compliance-store";
import { getTrialSendLimit } from "@/lib/trial";
import { acquireQueueWorkerLease, heartbeatQueueWorkerLease, releaseQueueWorkerLease } from "@/lib/queue-ops";
import { logger } from "@/lib/logger";
import { recordMetric } from "@/lib/telemetry";
import { filterEligibleSendingAccounts, resolveEmailProvider } from "@/lib/smtp-eligibility";

type EmailJobStatusValue = "PENDING" | "PROCESSING" | "SENT" | "FAILED" | "CANCELED";
type CampaignStatusValue = "DRAFT" | "SCHEDULED" | "RUNNING" | "COMPLETED" | "FAILED";

const BATCH_SIZE = 2;
const STALE_PROCESSING_MS = process.env.NODE_ENV === "production" ? 2 * 60 * 1000 : 10 * 60 * 1000;
const GLOBAL_QUEUE_WORKER_KEY = "campaign-email-queue";
const QUEUE_WORKER_LEASE_MS = 60_000;
const QUEUE_BACKPRESSURE_WARNING = Number(process.env.QUEUE_BACKPRESSURE_WARNING ?? 500);

type EmailJobInsert = {
  userId: string;
  campaignId: string;
  recipientId: string;
  step: number;
  subjectSnapshot: string;
  messageSnapshot: string;
  sendAt: Date;
  status: EmailJobStatusValue;
  attempts: number;
};

async function runPgTransaction<T>(work: (client: any) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function pickEligibleSmtpAccountForJob(
  accounts: SmtpAccountRecord[],
  input: {
    userId: string;
    campaignId: string;
    recipientId: string;
    planId?: string | null;
  }
) {
  const { eligibleAccounts } = filterEligibleSendingAccounts(accounts);
  if (eligibleAccounts.length === 0) {
    return null;
  }

  const plan = getPlanById(input.planId);
  if (!plan || !plan.capabilities.inboxRotation) {
    // Rotation is not supported for Lite. Return the first eligible inbox.
    return eligibleAccounts[0] || null;
  }

  const defaultAccount = pickSmtpAccountForJob(eligibleAccounts, input.campaignId, input.recipientId);
  if (!plan.capabilities.warmup) {
    return defaultAccount;
  }

  const usage = await getWarmupUsageToday(
    input.userId,
    eligibleAccounts.map((account) => account.fromEmail)
  );
  const ranked = [...eligibleAccounts];
  const preferredIndex = defaultAccount
    ? ranked.findIndex((account) => account.fromEmail === defaultAccount.fromEmail)
    : -1;

  if (preferredIndex > 0) {
    const [preferred] = ranked.splice(preferredIndex, 1);
    if (preferred) ranked.unshift(preferred);
  }

  for (const account of ranked) {
    const lane = buildWarmupLane(plan, {
      fromEmail: account.fromEmail,
      connectedAt: account.createdAt ?? account.updatedAt ?? null,
      usedToday: usage.get(account.fromEmail.trim().toLowerCase()) || 0
    });

    if (lane.remainingToday > 0) {
      return account;
    }
  }

  return null;
}

export async function assertActiveCampaignLimit(userId: string, activeCampaignLimit: number | null) {
  if (activeCampaignLimit === null) {
    return;
  }
  const activeCampaignsQuery = await dbClient.$queryRaw<any>(
    `SELECT COUNT(*)::int as count FROM "Campaign" WHERE "userId" = $1 AND status IN ('RUNNING', 'SCHEDULED')`,
    userId
  );
  const activeCampaigns = Array.isArray(activeCampaignsQuery)
    ? Number(activeCampaignsQuery[0]?.count ?? 0)
    : 0;
  if (activeCampaigns >= activeCampaignLimit) {
    throw new Error("Lite allows 1 active campaign. Upgrade to Starter for unlimited campaigns.");
  }
}

export async function launchCampaignQueue(userId: string, campaignId: string) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return launchCampaignForUser(userId, campaignId);
  }

  const { acquireQueueWorkerLease } = await import("@/lib/queue-ops");
  const lock = await acquireQueueWorkerLease({ workerKey: `launch-${campaignId}`, ttlMs: 60000 });
  if (!lock.acquired) throw new Error("Campaign is already being launched");

  try {
    const campaign = await dbClient.campaign.findFirst({
      where: { id: campaignId, userId },
      include: {
        recipients: true,
        followUps: {
          orderBy: { step: "asc" }
        }
      } as any
    });

    if (!campaign) {
      try {
        return await launchCampaignForUser(userId, campaignId);
      } catch {
        throw new Error("Campaign not found");
      }
    }

    if (campaign.recipients.length === 0) {
      throw new Error("Campaign has no recipients");
    }

    const { getSuppressedEmailsSet } = await import("@/lib/deliverability-store");
    const suppressedSet = await getSuppressedEmailsSet(
      userId,
      campaign.recipients.map((r: { email: string }) => r.email)
    );
    const eligibleRecipients = campaign.recipients.filter(
      (recipient: { email: string }) => !suppressedSet.has(recipient.email.trim().toLowerCase())
    );

    if (eligibleRecipients.length === 0) {
      throw new Error("All recipients are on the suppression list");
    }

    const entitlement = await resolveEntitlement(userId);
    if (!entitlement.hasAccess) {
      throw new Error("Active plan required before launching campaigns");
    }

    const plan = getPlanById(entitlement.planId);
    if (!plan) {
      throw new Error("Active plan required before launching campaigns");
    }

    const usageLimits = getPlanUsageLimits(plan);
    await assertActiveCampaignLimit(userId, usageLimits.activeCampaignLimit);

    const smtpAccounts = await listSmtpAccountsByUserId(userId);
    if (smtpAccounts.length === 0) {
      throw new Error("Connect a Gmail or custom SMTP inbox to start sending campaigns.");
    }

    const { eligibleAccounts, hasGmailReconnectRequired } = filterEligibleSendingAccounts(smtpAccounts);
    if (eligibleAccounts.length === 0) {
      if (hasGmailReconnectRequired) {
        throw new Error("Reconnect your Gmail account to start sending campaigns.");
      }
      throw new Error("Your connected inbox credentials are invalid or unsupported. Please check your inbox settings.");
    }
    const featureConfig = await getCampaignFeatureConfig(campaignId);

    if (featureConfig.abTest?.enabled && !plan.capabilities.abTesting) {
      throw new Error("A/B testing is not included in the Lite plan. Upgrade to Starter.");
    }

    if (campaign.followUps.length > usageLimits.maxFollowUps) {
      throw new Error(`Plan supports up to ${usageLimits.maxFollowUps} follow-ups`);
    }

    const sentCount = await dbClient.emailJob.count({
      where: { campaignId, status: "SENT" }
    });

    if (sentCount > 0) {
      throw new Error("Campaign has already started and cannot be relaunched");
    }

    let cursor = campaign.scheduledAt && campaign.scheduledAt > new Date() ? campaign.scheduledAt : new Date();
    const recipientFirstSendAt = new Map<string, Date>();
    const jobs: EmailJobInsert[] = [];

    for (const recipient of eligibleRecipients) {
      const sendAt = new Date(cursor);
      recipientFirstSendAt.set(recipient.id, sendAt);
      const variantContent = getVariantContent(
        featureConfig.abTest,
        recipient.id,
        { subject: campaign.subject, message: campaign.message },
        campaignId
      );

      jobs.push({
        userId,
        campaignId,
        recipientId: recipient.id,
        step: 1,
        subjectSnapshot: variantContent.subject,
        messageSnapshot: variantContent.message,
        sendAt,
        status: "PENDING",
        attempts: 0
      });

      cursor = new Date(
        cursor.getTime() +
          randomIntBetween(
            usageLimits.sendDelayRangeSeconds.min,
            usageLimits.sendDelayRangeSeconds.max
          ) *
            1000
      );
    }

    for (const followUp of campaign.followUps) {
      for (const recipient of eligibleRecipients) {
        const firstSendAt = recipientFirstSendAt.get(recipient.id);
        if (!firstSendAt) {
          continue;
        }

        jobs.push({
          userId,
          campaignId,
          recipientId: recipient.id,
          step: followUp.step,
          subjectSnapshot: followUp.subject,
          messageSnapshot: followUp.message,
          sendAt: addDays(firstSendAt, followUp.delayDays),
          status: "PENDING",
          attempts: 0
        });
      }
    }

    const nextStatus: CampaignStatusValue =
      campaign.scheduledAt && campaign.scheduledAt > new Date() ? "SCHEDULED" : "RUNNING";

    await runPgTransaction(async (client) => {
      await client.query(
        'DELETE FROM "EmailJob" WHERE "campaignId" = $1 AND status IN ($2, $3, $4, $5)',
        [campaignId, "PENDING", "PROCESSING", "FAILED", "CANCELED"]
      );

      const nowIso = new Date().toISOString();
      const INSERT_CHUNK_SIZE = 500;
      for (let offset = 0; offset < jobs.length; offset += INSERT_CHUNK_SIZE) {
        const chunk = jobs.slice(offset, offset + INSERT_CHUNK_SIZE);
        const values: unknown[] = [];
        const placeholders = chunk.map((job, idx) => {
          const base = idx * 12;
          values.push(
            randomUUID(),
            job.userId,
            job.campaignId,
            job.recipientId,
            job.step,
            job.subjectSnapshot,
            job.messageSnapshot,
            job.sendAt,
            job.status,
            job.attempts,
            nowIso,
            nowIso
          );
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12})`;
        });

        await client.query(
          `INSERT INTO "EmailJob" (id, "userId", "campaignId", "recipientId", step, "subjectSnapshot", "messageSnapshot", "sendAt", status, attempts, "createdAt", "updatedAt") VALUES ${placeholders.join(", ")}`,
          values
        );
      }

      await client.query('UPDATE "Campaign" SET status = $1, "updatedAt" = $2 WHERE id = $3', [
        nextStatus,
        nowIso,
        campaignId
      ]);
    });

    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("campaign_launched", userId, { campaignId, status: nextStatus, queued: jobs.length });

    return {
      queued: jobs.length,
      status: campaign.scheduledAt && campaign.scheduledAt > new Date() ? "scheduled" : "running"
    };
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }

    if (process.env.NODE_ENV === "production") {
      throw error;
    }

    console.error(
      "Primary DB unavailable during launch, using local store fallback:",
      error instanceof Error ? error.message : error
    );
    return launchCampaignForUser(userId, campaignId);
  } finally {
    try {
      const { releaseQueueWorkerLease } = await import("@/lib/queue-ops");
      await releaseQueueWorkerLease(`launch-${campaignId}`, lock.holderId);
    } catch {
      // Safe release in fallback
    }
  }
}

function isDatabaseUnavailable(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const errRecord = error as unknown as Record<string, unknown>;
  const code = typeof errRecord.code === "string" ? errRecord.code : "";
  const name = typeof errRecord.name === "string" ? errRecord.name : "";
  const message = typeof error.message === "string" ? error.message : "";
  const stack = typeof error.stack === "string" ? error.stack : "";

  if (["EPERM", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT"].includes(code)) {
    return true;
  }

  if (name === "AggregateError") {
    return true;
  }

  return /Can't reach database server|connect ECONNREFUSED|ECONNREFUSED|connect EPERM|EPERM|AggregateError|ENOTFOUND|tenant\/user|P1001|P1010|P1003|P2021|P2025/i.test(
    `${message}\n${stack}`
  );
}

async function getUsage(userId: string, limits: PlanUsageLimits) {
  const today = startOfUtcDay();
  const month = startOfUtcMonth();

  const [dailySent, monthlySent] = await Promise.all([
    countSentEmailLogsForUser(userId, today),
    countSentEmailLogsForUser(userId, month)
  ]);

  return {
    dailySent,
    monthlySent,
    dailyRemaining: Math.max(0, limits.dailyLimit - dailySent),
    monthlyRemaining: Math.max(0, limits.monthlyLimit - monthlySent)
  };
}

async function markCampaignIfDone(campaignId: string) {
  const rows = await dbClient.$queryRaw(
    `SELECT
      COUNT(*) FILTER (WHERE status IN ('PENDING', 'PROCESSING'))::int AS active_count,
      COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_count,
      COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent_count
    FROM "EmailJob"
    WHERE "campaignId" = $1`,
    campaignId
  );

  const counts = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
  const activeCount = Number(counts?.active_count ?? 0);
  const failedCount = Number(counts?.failed_count ?? 0);
  const sentCount = Number(counts?.sent_count ?? 0);

  if (activeCount > 0) {
    return;
  }

  if (failedCount === 0 && sentCount === 0) {
    return;
  }

  await dbClient.campaign.update({
    where: { id: campaignId },
    data: {
      status: failedCount > 0 ? "FAILED" : "COMPLETED",
      updatedAt: new Date()
    }
  });
}

async function requeueStaleProcessingJobs(userId?: string) {
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MS);
  let sql =
    'UPDATE "EmailJob" SET status = CASE WHEN attempts >= 3 THEN \'FAILED\' ELSE \'PENDING\' END, attempts = attempts + 1, error = CASE WHEN attempts >= 3 THEN \'Failed after repeated worker crashes\' ELSE \'Recovered after interrupted queue worker\' END, "updatedAt" = $2 WHERE status = $1 AND "updatedAt" <= $3';
  const values: Array<string | Date> = [
    "PROCESSING",
    new Date(),
    cutoff
  ];

  if (userId) {
    sql += ' AND "userId" = $4';
    values.push(userId);
  }

  await dbClient.$queryRaw(sql, ...values);
}

async function claimPendingJobsAtomic(maxJobs: number, userId?: string) {
  if (userId) {
    const rows = await dbClient.$queryRaw`
      UPDATE "EmailJob"
      SET status = 'PROCESSING', attempts = attempts + 1, "updatedAt" = NOW()
      WHERE id IN (
        SELECT id FROM "EmailJob"
        WHERE id IN (
          SELECT id FROM "EmailJob"
          WHERE status = 'PENDING'
            AND "sendAt" <= NOW()
            AND "userId" = ${userId}
            AND NOT EXISTS (
              SELECT 1 FROM "EmailJob" ej_proc
              WHERE ej_proc."userId" = ${userId}
                AND ej_proc.status = 'PROCESSING'
            )
            AND NOT EXISTS (
              SELECT 1 FROM "EmailLog"
              WHERE "userId" = ${userId}
                AND "createdAt" >= NOW() - INTERVAL '40 seconds'
            )
          ORDER BY "sendAt" ASC
          LIMIT 1
        )
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `;
    return Array.isArray(rows) ? rows.map((r: any) => r.id) : [];
  } else {
    const rows = await dbClient.$queryRaw`
      UPDATE "EmailJob"
      SET status = 'PROCESSING', attempts = attempts + 1, "updatedAt" = NOW()
      WHERE id IN (
        SELECT id FROM "EmailJob"
        WHERE id IN (
          SELECT id FROM (
            SELECT DISTINCT ON ("userId") id, "sendAt"
            FROM "EmailJob"
            WHERE status = 'PENDING'
              AND "sendAt" <= NOW()
              AND "userId" NOT IN (
                SELECT DISTINCT "userId" FROM "EmailJob"
                WHERE status = 'PROCESSING'
              )
              AND "userId" NOT IN (
                SELECT DISTINCT "userId" FROM "EmailLog"
                WHERE "createdAt" >= NOW() - INTERVAL '40 seconds'
              )
            ORDER BY "userId", "sendAt" ASC
          ) sub
          ORDER BY "sendAt" ASC
          LIMIT ${maxJobs}
        )
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `;
    return Array.isArray(rows) ? rows.map((r: any) => r.id) : [];
  }
}

async function releaseClaimedJob(jobId: string, reason: string, deferMinutes = 15) {
  const nextSendAt = new Date(Date.now() + deferMinutes * 60 * 1000);
  await dbClient.$queryRaw`
    UPDATE "EmailJob"
    SET status = 'PENDING',
        "sendAt" = ${nextSendAt},
        attempts = GREATEST(0, attempts - 1),
        error = ${reason},
        "updatedAt" = NOW()
    WHERE id = ${jobId}
  `;
}

async function persistJobOutcome(
  job: JobWithRelations,
  status: "SENT" | "FAILED",
  input: {
    subject: string;
    providerId?: string | null;
    error?: string | null;
  }
): Promise<string | null> {
  const logId = randomUUID();

  await runPgTransaction(async (client) => {
    if (status === "SENT") {
      await client.query(
        'UPDATE "EmailJob" SET status = $1, "sentAt" = $2, "providerId" = $3, error = NULL, "updatedAt" = $4 WHERE id = $5',
        ["SENT", new Date(), input.providerId ?? null, new Date(), job.id]
      );
    } else {
      await client.query(
        'UPDATE "EmailJob" SET status = $1, error = $2, "updatedAt" = $3 WHERE id = $4',
        ["FAILED", input.error ?? "Unknown SMTP error", new Date(), job.id]
      );
    }

    await client.query(
      'INSERT INTO "EmailLog" (id, "userId", "campaignId", "recipientId", step, "toEmail", subject, status, "providerId", error, "deliveryStatus", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)',
      [
        logId,
        job.userId,
        job.campaignId,
        job.recipientId,
        job.step,
        job.recipient.email,
        input.subject,
        status,
        input.providerId ?? null,
        input.error ?? null,
        status === "SENT" ? "sent" : "bounced",
        new Date(),
        new Date()
      ]
    );

    await client.query('UPDATE "Recipient" SET status = $1 WHERE id = $2', [status, job.recipientId]);
  });

  return logId;
}

type JobWithRelations = {
  id: string;
  userId: string;
  campaignId: string;
  recipientId: string;
  step: number;
  subjectSnapshot: string;
  messageSnapshot: string;
  attempts: number;
  recipient: {
    email: string;
    name: string | null;
    company: string | null;
    status?: string | null;
  };
};

async function processSingleJob(job: JobWithRelations, smtp: SmtpAccountRecord) {
  // Guard against missing recipient
  if (!job.recipient) {
    await dbClient.emailJob.update({
      where: { id: job.id },
      data: {
        status: "FAILED",
        error: "Recipient not found"
      }
    });
    return { ok: false as const };
  }

  const recipientStatus = (job.recipient.status ?? "").trim().toUpperCase();
  if (["BOUNCED", "UNSUBSCRIBED", "REPLIED", "FAILED"].includes(recipientStatus)) {
    await dbClient.emailJob.update({
      where: { id: job.id },
      data: {
        status: "CANCELED",
        error: `Recipient is inactive (${recipientStatus})`
      }
    });
    return { ok: false as const, error: `recipient_${recipientStatus.toLowerCase()}` };
  }

  const suppressed = await enforceSuppressionBeforeSend(job.userId, job.recipient.email);
  if (suppressed) {
    await dbClient.emailJob.update({
      where: { id: job.id },
      data: {
        status: "CANCELED",
        error: "Recipient is on the suppression list"
      }
    });
    return { ok: false as const, error: "suppressed" };
  }

  const subject = personalizeContent(job.subjectSnapshot, {
    name: job.recipient.name,
    company: job.recipient.company
  });

  const personalizedMessage = personalizeContent(job.messageSnapshot, {
    name: job.recipient.name,
    company: job.recipient.company
  });

  const { message: text, unsubscribeUrl } = await ensureUnsubscribeContent(
    job.userId,
    job.recipient.email,
    personalizedMessage
  );

  try {
    await trackSendingDomain(job.userId, smtp.fromEmail);

    const provider = resolveEmailProvider(smtp.host);

    const providerId = await sendCampaignEmail({
      provider,
      smtp: {
        userId: smtp.userId,
        host: smtp.host,
        port: smtp.port,
        username: smtp.username,
        encryptedPassword: smtp.encryptedPassword,
        fromEmail: smtp.fromEmail,
        secure: smtp.secure,
        ...(smtp.id ? { id: smtp.id } : {})
      },
      to: job.recipient.email,
      subject,
      text,
      unsubscribeUrl,
      ...(provider === "resend" ? { replyTo: smtp.fromEmail } : {})
    });

    await persistJobOutcome(job, "SENT", {
      subject,
      providerId
    });

    await createUsageEventForSend({
      userId: job.userId,
      campaignId: job.campaignId,
      recipientId: job.recipientId,
      step: job.step
    });
    await recordWarmupSend(job.userId, smtp.fromEmail);

    return { ok: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown SMTP error";
    
    if (message === "gmail_reconnect_required") {
      const userFacingMsg = "Gmail connection expired. Please reconnect your Gmail account to continue sending.";
      const logId = await persistJobOutcome(job, "FAILED", {
        subject,
        error: userFacingMsg
      });
      await recordSendFailureDeliverability({
        userId: job.userId,
        campaignId: job.campaignId,
        email: job.recipient.email,
        error: userFacingMsg,
        ...(logId ? { logId } : {})
      });
      // Save internal reason: gmail_reconnect_required
      await dbClient.emailJob.update({
        where: { id: job.id },
        data: {
          error: "gmail_reconnect_required"
        }
      });
      return { ok: false as const, error: userFacingMsg };
    }

    const messageLower = message.toLowerCase();
    
    // Check if error is likely permanent
    const isPermanentError = messageLower.includes("auth") || 
                             messageLower.includes("credentials") || 
                             messageLower.includes("spam") || 
                             messageLower.includes("blocked") || 
                             messageLower.includes("rejected");

    // Retry handling
    if (!isPermanentError && job.attempts < 4) {
      const delayMins = Math.pow(3, job.attempts); // 3m, 9m, 27m
      const nextSendAt = new Date(Date.now() + delayMins * 60 * 1000);
      
      await dbClient.emailJob.update({
        where: { id: job.id },
        data: {
          status: "PENDING",
          sendAt: nextSendAt,
          error: `Retry ${job.attempts}: ${message}`
        }
      });
      
      return { ok: false as const, error: message, retried: true };
    }

    const logId = await persistJobOutcome(job, "FAILED", {
      subject,
      error: message
    });

    await recordSendFailureDeliverability({
      userId: job.userId,
      campaignId: job.campaignId,
      email: job.recipient.email,
      error: message,
      ...(logId ? { logId } : {})
    });

    return { ok: false as const, error: message };
  }
}

async function processDueQueueFromPrimaryDb(maxJobs: number, userId?: string, leaseHolderId?: string) {
  try {
    await requeueStaleProcessingJobs(userId);

    if (!userId) {
      const readyCount = await dbClient.emailJob.count({
        where: {
          status: "PENDING",
          sendAt: {
            lte: new Date()
          }
        }
      });

      await recordMetric({
        category: "queue",
        name: "depth.ready",
        metricType: "gauge",
        value: readyCount,
        tags: { worker: GLOBAL_QUEUE_WORKER_KEY }
      });

      if (readyCount > QUEUE_BACKPRESSURE_WARNING) {
        logger.warn("queue.backpressure_warning", {
          readyCount,
          threshold: QUEUE_BACKPRESSURE_WARNING
        });
      }
    }

    const claimedJobIds = await claimPendingJobsAtomic(maxJobs, userId);

    if (claimedJobIds.length === 0) {
      return {
        processed: 0,
        sent: 0,
        failed: 0
      };
    }

    const dueJobs = await dbClient.emailJob.findMany({
      where: {
        id: { in: claimedJobIds }
      } as any, // Using type assertion to bypass strict typing if needed
      orderBy: {
        sendAt: "asc"
      },
      include: {
        recipient: {
          select: {
            email: true,
            name: true,
            company: true,
            status: true
          }
        }
      } as any
    });

    const smtpByUser = new Map<string, SmtpAccountRecord[]>();
    const uniqueUserIds = Array.from(new Set(dueJobs.map((job: JobWithRelations) => String(job.userId)))) as string[];

    await Promise.all(uniqueUserIds.map((id) => runDailyBounceRateCheck(id)));

    const [smtpAccounts, users] = await Promise.all([
      Promise.all(uniqueUserIds.map((userId) => listSmtpAccountsByUserId(userId))),
      Promise.all(uniqueUserIds.map((userId) => getUserById(userId)))
    ]);

    for (let index = 0; index < uniqueUserIds.length; index += 1) {
      const accs = smtpAccounts[index] ?? []; smtpByUser.set(uniqueUserIds[index] as string, accs);
    }

    const limitsByUser = new Map<string, PlanUsageLimits>();
    const entitlementByUser = new Map<string, Awaited<ReturnType<typeof resolveEntitlement>>>();
    const complianceByUser = new Map<string, Awaited<ReturnType<typeof getComplianceProfile>>>();
    const ageDaysByUser = new Map<string, number>();
    const pauseByUser = new Map<string, Awaited<ReturnType<typeof assertCampaignsNotPaused>>>();

    const entitlements = await Promise.all(uniqueUserIds.map((uid) => resolveEntitlement(uid)));
    for (let index = 0; index < uniqueUserIds.length; index += 1) {
      const uid = uniqueUserIds[index] as string;
      const entitlement = entitlements[index]!;
      entitlementByUser.set(uid, entitlement);
      if (!entitlement.hasAccess) {
        continue;
      }

      const plan = getPlanById(entitlement.planId);
      if (plan) {
        limitsByUser.set(uid, getPlanUsageLimits(plan));
      }
    }

    const activeLeaseKey = userId ? `queue_worker_user_${userId}` : GLOBAL_QUEUE_WORKER_KEY;
    let sent = 0;
    let failed = 0;
    const completedCampaigns = new Set<string>();

    await Promise.all(dueJobs.map(async (job) => {
      if (leaseHolderId) {
        await heartbeatQueueWorkerLease(activeLeaseKey, leaseHolderId, QUEUE_WORKER_LEASE_MS);
      }

      const entitlement = entitlementByUser.get(job.userId) ?? (await resolveEntitlement(job.userId));
      if (!entitlement.hasAccess) {
        await dbClient.emailJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            error: "BETA_ACCESS_EXPIRED"
          }
        });
        failed += 1;
        completedCampaigns.add(job.campaignId);
        return;
      }

      const smtpAccountsForUser = smtpByUser.get(job.userId) || [];
      const userLimits = limitsByUser.get(job.userId);
      const user = users[uniqueUserIds.indexOf(job.userId)];

      if (smtpAccountsForUser.length === 0) {
        await dbClient.emailJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            error: "Selected sending provider is not configured."
          }
        });
        failed += 1;
        completedCampaigns.add(job.campaignId);
        return;
      }

      const smtp = await pickEligibleSmtpAccountForJob(smtpAccountsForUser, {
        userId: job.userId,
        campaignId: job.campaignId,
        recipientId: job.recipientId,
        ...(user?.currentPlanId ? {planId: user.currentPlanId} : {})
      });
      if (!smtp) {
        await releaseClaimedJob(job.id, "No eligible SMTP account available yet");
        return;
      }

      if (!userLimits) {
        await dbClient.emailJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            error: "Active subscription required"
          }
        });
        failed += 1;
        completedCampaigns.add(job.campaignId);
        return;
      }

      let complianceProfile = complianceByUser.get(job.userId);
      if (complianceProfile === undefined) {
        complianceProfile = await getComplianceProfile(job.userId);
        complianceByUser.set(job.userId, complianceProfile);
      }
      let accountAgeDays = ageDaysByUser.get(job.userId);
      if (accountAgeDays === undefined) {
        accountAgeDays = await getUserAccountAgeDays(job.userId);
        ageDaysByUser.set(job.userId, accountAgeDays);
      }
      const trialLimit = user ? getTrialSendLimit(user) : null;
      const effectiveDailyCap = getEffectiveDailyCap(
        userLimits.dailyLimit,
        accountAgeDays,
        complianceProfile?.sendLimitOverride,
        trialLimit
      );

      const dailyLimit = effectiveDailyCap;

      const usage = await getUsage(job.userId, {
        ...userLimits,
        dailyLimit
      });

      if (trialLimit && usage.dailySent >= trialLimit * 0.8) {
        const { trackEvent } = await import("@/lib/event-tracker");
        await trackEvent("trial_near_limit", job.userId, { dailySent: usage.dailySent, trialLimit });
      }

      if (usage.dailyRemaining <= 0 || usage.monthlyRemaining <= 0) {
        console.log("plan limit reached, daily limit:", dailyLimit, "sent today count:", usage.dailySent, "job deferred.");
        await releaseClaimedJob(job.id, "Waiting for plan sending quota to reset");
        return;
      }

      let pauseCheck = pauseByUser.get(job.userId);
      if (pauseCheck === undefined) {
        pauseCheck = await assertCampaignsNotPaused(job.userId);
        pauseByUser.set(job.userId, pauseCheck);
      }
      if (pauseCheck.blocked) {
        await releaseClaimedJob(job.id, pauseCheck.reason || "Campaigns paused for deliverability");
        return;
      }

      const result = await processSingleJob(job, smtp);
      
      if (result.ok) {
        sent += 1;
      } else {
        logger.error("queue.job_delivery_failed", {
          jobId: job.id,
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          error: result.error,
          retried: result.retried
        });
        failed += 1;
      }

      completedCampaigns.add(job.campaignId);
    }));

    for (const campaignId of completedCampaigns) {
      await markCampaignIfDone(campaignId);
    }

    return {
      processed: dueJobs.length,
      sent,
      failed
    };
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }

    if (process.env.NODE_ENV === "production") {
      throw error;
    }

    console.error(
      "Primary DB unavailable during queue processing, using fallback store:",
      error instanceof Error ? error.message : error
    );
    return processDueQueueLocal(maxJobs);
  }
}

export async function processDueQueue(maxJobs = BATCH_SIZE) {
  if (process.env.NODE_ENV !== "production") {
    return processDueQueueLocal(maxJobs);
  }

  const lease = await acquireQueueWorkerLease({
    workerKey: GLOBAL_QUEUE_WORKER_KEY,
    ttlMs: QUEUE_WORKER_LEASE_MS,
    metadata: {
      maxJobs
    }
  });

  if (!lease.acquired) {
    await recordMetric({
      category: "queue",
      name: "worker.skipped_locked",
      tags: { worker: GLOBAL_QUEUE_WORKER_KEY }
    });
    return {
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: "lease_locked" as const
    };
  }

  try {
    return await processDueQueueFromPrimaryDb(maxJobs, undefined, lease.holderId);
  } finally {
    await releaseQueueWorkerLease(GLOBAL_QUEUE_WORKER_KEY, lease.holderId);
  }
}

export async function processDueQueueForUser(userId: string, maxJobs = 3) {
  const boundedJobs = Math.max(1, Math.min(maxJobs, BATCH_SIZE));

  if (process.env.NODE_ENV !== "production") {
    return processDueQueueLocal(boundedJobs);
  }

  const workerKey = `queue_worker_user_${userId}`;
  const lease = await acquireQueueWorkerLease({
    workerKey,
    ttlMs: QUEUE_WORKER_LEASE_MS,
    metadata: {
      userId,
      maxJobs: boundedJobs
    }
  });

  if (!lease.acquired) {
    await recordMetric({
      category: "queue",
      name: "worker.user_skipped_locked",
      tags: { worker: workerKey }
    });
    return {
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: "lease_locked" as const
    };
  }

  try {
    return await processDueQueueFromPrimaryDb(boundedJobs, userId, lease.holderId);
  } finally {
    await releaseQueueWorkerLease(workerKey, lease.holderId);
  }
}
