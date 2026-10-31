import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";
import { randomUUID } from "crypto";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const startTime = Date.now();

  // 1. Verify cron request authorization
  if (!isValidCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return NextResponse.json({
      success: true,
      recoveredCount: 0,
      cancelledCount: 0,
      elapsedMs: Date.now() - startTime,
      mode: "local_dev"
    });
  }

  const client = await pool.connect();
  let recoveredCount = 0;
  let cancelledCount = 0;

  try {
    // A. Reclaim stuck jobs (status = 'PROCESSING' locked > 15 minutes ago)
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
              error = 'Recovered: Job was stuck in processing status (db_batch)',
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

    // B. Cancel jobs for inactive campaigns (paused, draft, completed, cancelled)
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

    // C. Cancel/Skip jobs for inactive or suppressed contacts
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

    const elapsed = Date.now() - startTime;
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [randomUUID(), "cron.queue_recovery", JSON.stringify({ success: true, durationMs: elapsed, recoveredCount, cancelledCount })]
    );
    logger.info("recovery.cron_completed", { recoveredCount, cancelledCount, elapsedMs: elapsed, mode: "db_batch" });

    return NextResponse.json({
      success: true,
      recoveredCount,
      cancelledCount,
      elapsedMs: elapsed,
      mode: "db_batch"
    });
  } catch (error: any) {
    const elapsed = Date.now() - startTime;
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [randomUUID(), "cron.queue_recovery", JSON.stringify({ success: false, durationMs: elapsed, error: error.message || String(error) })]
    );
    logger.error("recovery.cron_failed", { error: error.message || String(error) });
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  } finally {
    client.release();
  }
}
