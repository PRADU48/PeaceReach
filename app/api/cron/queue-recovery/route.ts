import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";
import { randomUUID } from "crypto";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { recoverEmailQueueJobs } from "@/lib/queue-recovery";

export const dynamic = "force-dynamic";
export const maxDuration = 10; // INTERNAL-ONLY: Vercel Free limits (10s)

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

  try {
    const { recoveredCount, cancelledCount, skippedDueToLease } = await recoverEmailQueueJobs({
      reason: "cron_queue_recovery"
    });

    const elapsed = Date.now() - startTime;
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [
        randomUUID(),
        "cron.queue_recovery",
        JSON.stringify({
          success: true,
          durationMs: elapsed,
          recoveredCount,
          cancelledCount,
          skippedDueToLease: Boolean(skippedDueToLease)
        })
      ]
    );
    logger.info("recovery.cron_completed", {
      recoveredCount,
      cancelledCount,
      skippedDueToLease: Boolean(skippedDueToLease),
      elapsedMs: elapsed,
      mode: "db_batch"
    });

    return NextResponse.json({
      success: true,
      recoveredCount,
      cancelledCount,
      skippedDueToLease: Boolean(skippedDueToLease),
      elapsedMs: elapsed,
      mode: "db_batch"
    });
  } catch (error: unknown) {
    const elapsed = Date.now() - startTime;
    const message = error instanceof Error ? error.message : String(error);
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [randomUUID(), "cron.queue_recovery", JSON.stringify({ success: false, durationMs: elapsed, error: message })]
    );
    logger.error("recovery.cron_failed", { error: message });
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
