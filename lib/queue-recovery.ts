import { pool } from "@/lib/db";
import { acquireQueueWorkerLease, releaseQueueWorkerLease } from "@/lib/queue-ops";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

export type QueueRecoveryResult = {
  recoveredCount: number;
  cancelledCount: number;
  skippedDueToLease?: boolean;
};

/**
 * Atomically recovers stuck PROCESSING email jobs and cancels PENDING jobs
 * belonging to inactive campaigns or suppressed/inactive recipients.
 *
 * Uses both a short-lived worker lease and row-level `FOR UPDATE SKIP LOCKED`
 * inside a transaction to prevent duplicate recovery or race conditions with
 * active dispatch workers.
 */
export async function recoverEmailQueueJobs(options?: {
  reason?: "cron_queue_recovery" | "internal_worker";
}): Promise<QueueRecoveryResult> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return { recoveredCount: 0, cancelledCount: 0 };
  }

  const lease = await acquireQueueWorkerLease({
    workerKey: "email-queue-recovery",
    ttlMs: 45_000,
    metadata: { reason: options?.reason ?? "cron_queue_recovery" }
  });

  if (!lease.acquired) {
    return { recoveredCount: 0, cancelledCount: 0, skippedDueToLease: true };
  }

  const client = await pool.connect();
  let recoveredCount = 0;
  let cancelledCount = 0;
  const reasonTag = options?.reason ?? "cron_queue_recovery";

  try {
    await client.query("BEGIN");

    // 1. Reclaim stuck jobs (status = 'PROCESSING' locked > 15 minutes ago)
    const stuckJobsQuery = await client.query<{ id: string; attempts: number }>(
      `
      SELECT id, attempts
      FROM "EmailJob"
      WHERE status = 'PROCESSING'
        AND "updatedAt" <= now() - INTERVAL '15 minutes'
      FOR UPDATE SKIP LOCKED
      `
    );

    for (const job of stuckJobsQuery.rows) {
      if (job.attempts < 3) {
        await client.query(
          `
          UPDATE "EmailJob"
          SET status = 'PENDING',
              error = $2,
              "updatedAt" = now()
          WHERE id = $1
            AND status = 'PROCESSING'
          `,
          [job.id, `Recovered: Job was stuck in processing status (${reasonTag})`]
        );
        recoveredCount++;
      } else {
        const failedUpdate = await client.query(
          `
          UPDATE "EmailJob"
          SET status = 'FAILED',
              error = 'Failed: Stuck in processing state repeatedly (recovery timeout)',
              "updatedAt" = now()
          WHERE id = $1
            AND status = 'PROCESSING'
          RETURNING id
          `,
          [job.id]
        );

        if ((failedUpdate.rowCount ?? 0) > 0) {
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
    }

    // 2. Cancel PENDING jobs for inactive campaigns
    const inactiveCampaignCancel = await client.query(
      `
      WITH target_jobs AS (
        SELECT j.id
        FROM "EmailJob" j
        JOIN "Campaign" c ON j."campaignId" = c.id
        WHERE j.status = 'PENDING'
          AND UPPER(c.status) IN ('DRAFT', 'COMPLETED', 'FAILED', 'PAUSED', 'CANCELLED', 'CANCELED')
        FOR UPDATE OF j SKIP LOCKED
      )
      UPDATE "EmailJob" j
      SET status = 'CANCELED',
          error = 'Cancelled: Campaign is no longer active',
          "updatedAt" = now()
      FROM target_jobs t
      WHERE j.id = t.id
      `
    );
    cancelledCount += inactiveCampaignCancel.rowCount ?? 0;

    // 3. Cancel PENDING jobs for inactive or suppressed contacts
    const suppressedContactsCancel = await client.query(
      `
      WITH target_jobs AS (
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
        FOR UPDATE OF j SKIP LOCKED
      )
      UPDATE "EmailJob" j
      SET status = 'CANCELED',
          error = 'Skipped: Contact is suppressed or inactive',
          "updatedAt" = now()
      FROM target_jobs t
      WHERE j.id = t.id
      `
    );
    cancelledCount += suppressedContactsCancel.rowCount ?? 0;

    await client.query("COMMIT");
    return { recoveredCount, cancelledCount };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback error if connection is already broken
    }
    throw error;
  } finally {
    client.release();
    await releaseQueueWorkerLease("email-queue-recovery", lease.holderId).catch(() => {});
  }
}
