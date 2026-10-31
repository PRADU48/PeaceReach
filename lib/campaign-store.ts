// Campaign Storage: Database operations for campaigns
// Using raw SQL queries via dbClient.$queryRaw

import { dbClient } from "@/lib/drizzle-client";
import {
  getLocalCampaignDetailById,
  getLocalUserCampaignSummaries,
  getLocalUserDashboardStats
} from "@/lib/local-store";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";
import { cache } from "react";

export type CampaignDetailRecord = {
  id: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: string | null;
};

export type CampaignRecipientRecord = {
  id: string;
  email: string;
  name: string | null;
  company: string | null;
  status: string;
};

export type CampaignFollowUpRecord = {
  id: string;
  step: number;
  delayDays: number;
  subject: string;
  message: string;
};

export type CampaignEmailLogRecord = {
  id: string;
  recipientId: string | null;
  createdAt: string;
  toEmail: string;
  step: number;
  status: string;
  error: string | null;
};

export type CampaignDetailView = {
  id: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: Date | null;
  recipients: CampaignRecipientRecord[];
  followUps: CampaignFollowUpRecord[];
  emailJobs: Array<{
    id: string;
    recipientId: string;
    sendAt: Date;
    step: number;
    status: string;
  }>;
  emailLogs: Array<{
    id: string;
    recipientId: string | null;
    createdAt: Date;
    toEmail: string;
    step: number;
    status: string;
    error: string | null;
  }>;
};

export async function getCampaignDetailById(userId: string, campaignId: string) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return getLocalCampaignDetailById(userId, campaignId);
  }

  try {
    const campaignResult = await dbClient.$queryRaw`
      SELECT id, name, subject, message, status, "scheduledAt"
      FROM "Campaign"
      WHERE id = ${campaignId} AND "userId" = ${userId}
      LIMIT 1
    `;
    
    const campaign = (campaignResult as any[])[0];

    if (!campaign) {
      const localCampaignDetail = await getLocalCampaignDetailById(userId, campaignId);
      return localCampaignDetail;
    }

    const [emailLogStats, recipients, followUps, emailJobs, emailLogs] = await Promise.all([
      dbClient.$queryRaw`
        SELECT status, COUNT(*) as count
        FROM "EmailLog"
        WHERE "campaignId" = ${campaignId}
        GROUP BY status
      `,
      dbClient.$queryRaw`
        SELECT id, email, name, company, status
        FROM "Recipient"
        WHERE "campaignId" = ${campaignId}
        ORDER BY "createdAt" ASC
      `,
      dbClient.$queryRaw`
        SELECT id, step, "delayDays", subject, message
        FROM "FollowUp"
        WHERE "campaignId" = ${campaignId}
        ORDER BY step ASC
      `,
      dbClient.$queryRaw`
        SELECT id, "recipientId", "sendAt", step, status, error
        FROM "EmailJob"
        WHERE "campaignId" = ${campaignId}
        ORDER BY step ASC, "sendAt" ASC
      `,
      dbClient.$queryRaw`
        SELECT id, "recipientId", "createdAt", "toEmail", step, status, error
        FROM "EmailLog"
        WHERE "campaignId" = ${campaignId}
        ORDER BY "createdAt" DESC
        LIMIT 100
      `
    ]);

    let sentLogs = 0;
    let failedLogs = 0;
    for (const stat of emailLogStats as any[]) {
      if (stat.status === 'SENT') sentLogs = parseInt(stat.count) || 0;
      if (stat.status === 'FAILED') failedLogs = parseInt(stat.count) || 0;
    }

    const pendingResult = await dbClient.$queryRaw`
      SELECT COUNT(*) as count
      FROM "EmailJob"
      WHERE "campaignId" = ${campaignId}
      AND status IN ('PENDING', 'PROCESSING')
    `;
    const pendingJobs = parseInt((pendingResult as any[])[0]?.count) || 0;
    const blockedReason =
      (emailJobs as any[]).find(
        (job) =>
          ["PENDING", "PROCESSING"].includes(job.status) &&
          typeof job.error === "string" &&
          job.error.trim().length > 0
      )?.error || null;

    return {
      campaign: campaign as CampaignDetailRecord,
      recipients: (recipients as any[]).map(r => ({
        id: r.id,
        email: r.email,
        name: r.name || null,
        company: r.company || null,
        status: r.status
      })) as CampaignRecipientRecord[],
      followUps: (followUps as any[]).map(f => ({
        id: f.id,
        step: f.step,
        delayDays: f.delayDays,
        subject: f.subject,
        message: f.message
      })) as CampaignFollowUpRecord[],
      emailJobs: (emailJobs as any[]).map(job => ({
        id: job.id,
        recipientId: job.recipientId,
        sendAt: new Date(job.sendAt),
        step: job.step,
        status: job.status
      })),
      emailLogs: (emailLogs as any[]).map(log => ({
        id: log.id,
        recipientId: log.recipientId ?? null,
        createdAt: new Date(log.createdAt),
        toEmail: log.toEmail,
        step: log.step,
        status: log.status,
        error: log.error
      })),
      progressCounts: {
        pendingJobs,
        sentLogs,
        failedLogs,
        blockedReason
      }
    };
  } catch (error) {
    console.error('getCampaignDetailById error:', error);
    if (!isDatabaseUnavailable(error)) throw error;
    return getLocalCampaignDetailById(userId, campaignId);
  }
}

export const getUserCampaignSummaries = cache(async (userId: string, limit?: number) => {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return getLocalUserCampaignSummaries(userId, limit);
  }

  try {
    const normalizedLimit =
      typeof limit === "number" ? Math.max(1, Math.min(Math.trunc(limit), 1000)) : undefined;

    const result =
      typeof normalizedLimit === "number"
        ? await dbClient.$queryRaw`
            SELECT 
              c.id, c.name, c.subject, c.message, c.status, c."scheduledAt", 
              c."createdAt", c."updatedAt",
              (SELECT COUNT(*)::int FROM "Recipient" r WHERE r."campaignId" = c.id) as recipients_count,
              (SELECT COUNT(*)::int FROM "EmailJob" ej WHERE ej."campaignId" = c.id) as email_jobs_count
            FROM "Campaign" c
            WHERE c."userId" = ${userId}
            ORDER BY c."createdAt" DESC
            LIMIT ${normalizedLimit}
          `
        : await dbClient.$queryRaw`
            SELECT 
              c.id, c.name, c.subject, c.message, c.status, c."scheduledAt", 
              c."createdAt", c."updatedAt",
              (SELECT COUNT(*)::int FROM "Recipient" r WHERE r."campaignId" = c.id) as recipients_count,
              (SELECT COUNT(*)::int FROM "EmailJob" ej WHERE ej."campaignId" = c.id) as email_jobs_count
            FROM "Campaign" c
            WHERE c."userId" = ${userId}
            ORDER BY c."createdAt" DESC
          `;
    
    const campaigns = (result as any[]).map(row => ({
      id: row.id,
      name: row.name,
      subject: row.subject,
      message: row.message,
      status: row.status,
      scheduledAt: row.scheduledAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      _count: {
        recipients: parseInt(row.recipients_count) || 0,
        emailJobs: parseInt(row.email_jobs_count) || 0
      }
    }));

    if (campaigns.length === 0) return [];

    const campaignIds = campaigns.map((c: any) => c.id);

    const [emailLogStats, pendingJobErrors] = await Promise.all([
      dbClient.$queryRaw`
      SELECT 
        "campaignId",
        status,
        COUNT(*) as count
      FROM "EmailLog"
      WHERE "campaignId" = ANY(${campaignIds}::text[])
      GROUP BY "campaignId", status
    `,
      dbClient.$queryRaw`
      SELECT "campaignId", error
      FROM "EmailJob"
      WHERE "campaignId" = ANY(${campaignIds}::text[])
      AND status IN ('PENDING', 'PROCESSING')
      AND error IS NOT NULL
      ORDER BY "sendAt" ASC
    `
    ]);

    const statsByCampaign = new Map<string, { sent: number; failed: number }>();
    for (const stat of emailLogStats as any[]) {
      const existing = statsByCampaign.get(stat.campaignId) || { sent: 0, failed: 0 };
      if (stat.status === 'SENT') existing.sent = parseInt(stat.count) || 0;
      if (stat.status === 'FAILED') existing.failed = parseInt(stat.count) || 0;
      statsByCampaign.set(stat.campaignId, existing);
    }

    const blockedReasonByCampaign = new Map<string, string>();
    for (const job of pendingJobErrors as any[]) {
      if (!blockedReasonByCampaign.has(job.campaignId) && typeof job.error === "string" && job.error.trim().length > 0) {
        blockedReasonByCampaign.set(job.campaignId, job.error);
      }
    }

    return campaigns.map((campaign: any) => {
      const stats = statsByCampaign.get(campaign.id) || { sent: 0, failed: 0 };
      const sent = stats.sent;
      const failed = stats.failed;
      const done = sent + failed;
      const totalJobs = campaign._count?.emailJobs || 0;
      const percent = totalJobs > 0 ? Math.min(100, Math.round((done / totalJobs) * 100)) : 0;

      return {
        id: campaign.id,
        name: campaign.name,
        subject: campaign.subject,
        message: campaign.message,
        status: campaign.status,
        scheduledAt: campaign.scheduledAt ? new Date(campaign.scheduledAt) : null,
        createdAt: new Date(campaign.createdAt),
        updatedAt: new Date(campaign.updatedAt),
        _count: {
          recipients: campaign._count.recipients,
          emailJobs: totalJobs,
          emailLogs: done
        },
        stats: { sent, failed, done, percent, blockedReason: blockedReasonByCampaign.get(campaign.id) || null }
      };
    });
  } catch (error) {
    console.error('getUserCampaignSummaries error:', error);
    if (!isDatabaseUnavailable(error)) throw error;
    return getLocalUserCampaignSummaries(userId, limit);
  }
});

export const getUserDashboardStats = cache(async (userId: string) => {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return getLocalUserDashboardStats(userId);
  }

  try {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));

    const [sentToday, sentMonth, campaignStatsResult] = await Promise.all([
      (async () => {
        try {
          const result = await dbClient.$queryRaw`
            SELECT COUNT(*) as count
            FROM "UsageEvent"
            WHERE "userId" = ${userId}
            AND "eventType" = 'EMAIL_SENT'
            AND "createdAt" >= ${startOfToday}
          `;
          return parseInt((result as any[])[0]?.count) || 0;
        } catch {
          const result = await dbClient.$queryRaw`
            SELECT COUNT(*) as count
            FROM "EmailLog"
            WHERE "userId" = ${userId}
            AND status = 'SENT'
            AND "createdAt" >= ${startOfToday}
          `;
          return parseInt((result as any[])[0]?.count) || 0;
        }
      })(),
      (async () => {
        try {
          const result = await dbClient.$queryRaw`
            SELECT COUNT(*) as count
            FROM "UsageEvent"
            WHERE "userId" = ${userId}
            AND "eventType" = 'EMAIL_SENT'
            AND "createdAt" >= ${startOfMonth}
          `;
          return parseInt((result as any[])[0]?.count) || 0;
        } catch {
          const result = await dbClient.$queryRaw`
            SELECT COUNT(*) as count
            FROM "EmailLog"
            WHERE "userId" = ${userId}
            AND status = 'SENT'
            AND "createdAt" >= ${startOfMonth}
          `;
          return parseInt((result as any[])[0]?.count) || 0;
        }
      })(),
      dbClient.$queryRaw`
        SELECT status
        FROM "Campaign"
        WHERE "userId" = ${userId}
      `
    ]);

    const campaignStats = campaignStatsResult as any[];

    const runningCount = campaignStats.filter((c: any) => ['RUNNING', 'SCHEDULED'].includes(c.status)).length;

    return { sentToday, sentMonth, runningCount };
  } catch (error) {
    console.error('getUserDashboardStats error:', error);
    if (!isDatabaseUnavailable(error)) throw error;
    return getLocalUserDashboardStats(userId);
  }
});
