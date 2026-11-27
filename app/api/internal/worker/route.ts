import { processWebhookQueue } from "@/lib/billing/service";
import { processTransactionalEmailOutbox } from "@/lib/transactional-mail";
import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";
import { pool } from "@/lib/db";
import { withApiErrorHandling } from "@/lib/error-core";
import { randomUUID } from "crypto";
import { processDueQueue } from "@/lib/campaign-queue";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { getEmailJobCountsLocal } from "@/lib/local-store";
import { recoverEmailQueueJobs } from "@/lib/queue-recovery";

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
  return recoverEmailQueueJobs({ reason: "internal_worker" });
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
    const recoveryResult = results[2];
    if (recoveryResult && recoveryResult.status === "fulfilled") {
      requeuedRecovered = (recoveryResult.value as any)?.recoveredCount || 0;
    }
    const dispatchResult = results[3];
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

    const transactionalCount =
      results[0]?.status === "fulfilled" ? Number((results[0].value as any)?.processed || 0) : 0;
    const webhookCount =
      results[1]?.status === "fulfilled" ? Number((results[1].value as any)?.processed || 0) : 0;
    const recoveryCancelledCount =
      results[2]?.status === "fulfilled" ? Number((results[2].value as any)?.cancelledCount || 0) : 0;
    const dispatchProcessedCount =
      dispatchResult?.status === "fulfilled"
        ? Number((dispatchResult.value as any)?.payload?.processed || 0)
        : 0;
    const totalWorkPerformed =
      transactionalCount +
      webhookCount +
      requeuedRecovered +
      recoveryCancelledCount +
      dispatchProcessedCount;

    const executionTimeMs = Date.now() - startTime;
    logger.info("cron.worker_completed", {
      executionTimeMs,
      tasksProcessed: results.length,
      totalWorkPerformed,
      failures: failures.length
    });

    if (!isLocalDevNoDb && (failures.length > 0 || totalWorkPerformed > 0)) {
      await pool.query(
        `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
         VALUES ($1, $2, NULL, $3, NOW())`,
        [
          randomUUID(),
          "cron.worker",
          JSON.stringify({ success: failures.length === 0, durationMs: executionTimeMs, totalWorkPerformed, failures: failures.length })
        ]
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
