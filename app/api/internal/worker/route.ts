import { processWebhookQueue, runBillingReconciliation } from "@/lib/billing/service";
import { processTransactionalEmailOutbox } from "@/lib/transactional-mail";
import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";
import { pool } from "@/lib/db";
import { withApiErrorHandling } from "@/lib/error-core";
import { randomUUID } from "crypto";
import { processDueQueue } from "@/lib/campaign-queue";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { getEmailJobCountsLocal } from "@/lib/local-store";

export const dynamic = "force-dynamic";
export const maxDuration = 10; // INTERNAL-ONLY: Vercel Free limits

async function dispatchCampaignQueue() {
  try {
    const result = await processDueQueue(2);
    return { ok: true, skipped: false, reason: "native_dispatch", payload: result };
  } catch (e) {
    throw new Error(`native dispatch failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

async function runInlineQueueRecovery() {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return { recoveredCount: 0, cancelledCount: 0 };
  }

  const client = await pool.connect();
  let recoveredCount = 0;
  let cancelledCount = 0;

  try {
    // 1. Reclaim stuck jobs (status = 'PROCESSING' locked > 15 minutes ago)
    const stuckJobsQuery = await client.query(
      `
      SELECT id, attempts FROM "EmailJob"
      WHERE status = 'PROCESSING'
        AND "updatedAt" <= now() - INTERVAL '15 minutes'
      `
    );

    for (const job of stuckJobsQuery.rows) {
      if (job.attempts < 3) {
        // Reset to 'PENDING' for next cron claim cycle
        await client.query(
          `
          UPDATE "EmailJob"
          SET status = 'PENDING',
              error = 'Recovered: Job was stuck in processing status (lease timeout)',
              "updatedAt" = now()
          WHERE id = $1
          `,
          [job.id]
        );
        recoveredCount++;
      } else {
        // Mark failed after too many attempts
        await client.query(
          `
          UPDATE "EmailJob"
          SET status = 'FAILED',
              error = 'Failed: Stuck in processing state repeatedly (recovery timeout)',
              "updatedAt" = now()
          WHERE id = $1
          `,
          [job.id]
        );
        
        await client.query(
          `INSERT INTO "EmailLog" (id, "userId", "campaignId", "recipientId", step, "toEmail", subject, status, "providerId", error, "deliveryStatus", "createdAt", "updatedAt")
           SELECT gen_random_uuid(), ej."userId", ej."campaignId", ej."recipientId", ej.step, COALESCE(r.email, ''), ej."subjectSnapshot", 'FAILED', NULL, 'Failed: Stuck in processing state repeatedly (recovery timeout)', 'bounced', now(), now()
           FROM "EmailJob" ej
           LEFT JOIN "Recipient" r ON ej."recipientId" = r.id
           WHERE ej.id = $1`,
          [job.id]
        );
        recoveredCount++;
      }
    }

    // 2. Cancel jobs for inactive campaigns (paused, draft, completed, cancelled)
    const inactiveCampaignJobsQuery = await client.query(
      `
      SELECT j.id
      FROM "EmailJob" j
      JOIN "Campaign" c ON j."campaignId" = c.id
      WHERE j.status = 'PENDING'
        AND UPPER(c.status) IN ('DRAFT', 'COMPLETED', 'FAILED', 'PAUSED', 'CANCELLED', 'CANCELED')
      `
    );

    for (const job of inactiveCampaignJobsQuery.rows) {
      await client.query(
        `UPDATE "EmailJob" SET status = 'CANCELED', error = 'Cancelled: Campaign is no longer active', "updatedAt" = now() WHERE id = $1`,
        [job.id]
      );
      cancelledCount++;
    }

    // 3. Cancel/Skip jobs for inactive or suppressed contacts
    const suppressedContactsJobsQuery = await client.query(
      `
      SELECT j.id
      FROM "EmailJob" j
      JOIN "Recipient" r ON j."recipientId" = r.id
      WHERE j.status = 'PENDING'
        AND (
          UPPER(r.status) IN ('FAILED', 'UNSUBSCRIBED', 'REPLIED', 'BOUNCED')
          OR EXISTS (
            SELECT 1 FROM suppression_list s
            JOIN campaigns wc ON wc.id = j."campaignId"::uuid
            WHERE s.workspace_id = wc.workspace_id AND s.email = r.email
          )
          OR EXISTS (
            SELECT 1 FROM unsubscribes u
            JOIN campaigns wc ON wc.id = j."campaignId"::uuid
            WHERE u.workspace_id = wc.workspace_id AND u.email = r.email
          )
        )
      `
    );

    for (const job of suppressedContactsJobsQuery.rows) {
      await client.query(
        `UPDATE "EmailJob" SET status = 'CANCELED', error = 'Skipped: Contact is suppressed or inactive', "updatedAt" = now() WHERE id = $1`,
        [job.id]
      );
      cancelledCount++;
    }

    return { recoveredCount, cancelledCount };
  } finally {
    client.release();
  }
}

export const GET = withApiErrorHandling(async function GET(request: Request) {
  const startTime = Date.now();

  if (!isValidCronRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  logger.info("cron.worker_started", { timestamp: new Date().toISOString() });

  const isLocalDevNoDb = process.env.NODE_ENV !== "production" && !isDatabaseConfigured();

  try {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Worker 9s execution timeout")), 9000)
    );

    const workerTask = Promise.allSettled([
      isLocalDevNoDb
        ? Promise.resolve({ processed: 0, sent: 0, failed: 0 })
        : processTransactionalEmailOutbox({ limit: 3 }),
      isLocalDevNoDb
        ? Promise.resolve({ processed: 0, skipped: "local_dev" })
        : processWebhookQueue({ limit: 3 }),
      isLocalDevNoDb
        ? Promise.resolve({ scanned: 0, repaired: 0 })
        : runBillingReconciliation({ limit: 3 }),
      runInlineQueueRecovery(),
      dispatchCampaignQueue()
    ]);

    const results = await Promise.race([workerTask, timeoutPromise]) as PromiseSettledResult<any>[];

    const failures = results.filter((r) => r.status === "rejected");

    if (failures.length > 0) {
      failures.forEach((f, index) => {
        const reason = (f as PromiseRejectedResult).reason;
        logger.error("cron.worker_task_failed", {
          error: reason instanceof Error ? reason.message : String(reason),
          taskIndex: index
        });
      });
    }

    let requeuedRecovered = 0;
    const recoveryResult = results[3];
    if (recoveryResult && recoveryResult.status === "fulfilled") {
      requeuedRecovered = (recoveryResult.value as any)?.recoveredCount || 0;
    }
    const dispatchResult = results[4];
    const dispatchSummary =
      dispatchResult?.status === "fulfilled"
        ? dispatchResult.value
        : { ok: false, skipped: false, reason: (dispatchResult as PromiseRejectedResult | undefined)?.reason instanceof Error ? (dispatchResult as PromiseRejectedResult).reason.message : "dispatch_failed" };

    if (dispatchSummary && typeof dispatchSummary === "object" && "ok" in dispatchSummary) {
      if ((dispatchSummary as any).ok) {
        logger.info("cron.worker_dispatch_completed", {
          url: (dispatchSummary as any).url,
          payload: (dispatchSummary as any).payload
        });
      } else {
        logger.error("cron.worker_dispatch_failed", {
          summary: dispatchSummary
        });
      }
    }

    // Query metrics counts directly from database or local store
    let counts = { due: 0, claimed: 0, sent: 0, failed: 0, completed: 0, skipped: 0 };
    if (isLocalDevNoDb) {
      counts = await getEmailJobCountsLocal();
    } else {
      const clientForCounts = await pool.connect();
      try {
        const countsRes = await clientForCounts.query(
          `
          SELECT
            COUNT(CASE WHEN status = 'PENDING' AND "sendAt" <= now() THEN 1 END) as due,
            COUNT(CASE WHEN status = 'PROCESSING' THEN 1 END) as claimed,
            COUNT(CASE WHEN status = 'SENT' THEN 1 END) as sent,
            COUNT(CASE WHEN status = 'FAILED' THEN 1 END) as failed,
            COUNT(CASE WHEN status = 'SENT' THEN 1 END) as completed,
            COUNT(CASE WHEN status = 'CANCELED' THEN 1 END) as skipped
          FROM "EmailJob"
          `
        );
        if (countsRes.rows[0]) {
          const row = countsRes.rows[0];
          counts = {
            due: parseInt(row.due || "0", 10),
            claimed: parseInt(row.claimed || "0", 10),
            sent: parseInt(row.sent || "0", 10),
            failed: parseInt(row.failed || "0", 10),
            completed: parseInt(row.completed || "0", 10),
            skipped: parseInt(row.skipped || "0", 10)
          };
        }
      } finally {
        clientForCounts.release();
      }
    }

    const executionTimeMs = Date.now() - startTime;
    logger.info("cron.worker_completed", {
      executionTimeMs,
      tasksProcessed: results.length,
      failures: failures.length
    });

    if (!isLocalDevNoDb) {
      await pool.query(
        `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
         VALUES ($1, $2, NULL, $3, NOW())`,
        [randomUUID(), "cron.worker", JSON.stringify({ success: true, durationMs: executionTimeMs, failures: failures.length })]
      );
    }

    return Response.json({
      success: true,
      message: "Worker executed",
      executionTimeMs,
      failures: failures.length,
      counts: {
        due: counts.due,
        claimed: counts.claimed,
        sent: counts.sent,
        failed: counts.failed,
        completed: counts.completed,
        "requeued/recovered": requeuedRecovered,
        skipped: counts.skipped
      },
      dispatch: dispatchSummary
    });
  } catch (error) {
    const executionTimeMs = Date.now() - startTime;
    if (!isLocalDevNoDb) {
      try {
        await pool.query(
          `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
           VALUES ($1, $2, NULL, $3, NOW())`,
          [
            randomUUID(),
            "cron.worker",
            JSON.stringify({ success: false, durationMs: executionTimeMs, error: error instanceof Error ? error.message : String(error) })
          ]
        );
      } catch {
        // Suppress secondary audit logging error
      }
    }
    logger.error("cron.worker_fatal_error", {
      error: error instanceof Error ? error.message : String(error),
      executionTimeMs
    });
    return Response.json({ error: "Internal Server Error" }, { status: 500 });
  }
});

export const POST = withApiErrorHandling(async function POST(request: Request) {
  return (GET as any)(request);
});
