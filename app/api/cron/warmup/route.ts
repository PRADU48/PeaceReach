import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";
import { pool } from "@/lib/db";
import { randomUUID } from "crypto";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

export const dynamic = "force-dynamic";
export const maxDuration = 10; // INTERNAL-ONLY: Vercel Free limit (10s)

export async function GET(request: Request) {
  const startedAt = Date.now();
  if (!isValidCronRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return Response.json({ success: true, message: "Warmup sequence check completed (local dev)", mode: "local_dev" });
  }

  logger.info("cron.warmup_started");
  // Warmup is integrated into the campaign queue sending as part of mailbox ramp-up tracking.
  // This endpoint can be used in the future to dispatch dedicated peer-to-peer warmup swaps.
  const durationMs = Date.now() - startedAt;
  await pool.query(
    `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
     VALUES ($1, $2, NULL, $3, NOW())`,
    [randomUUID(), "cron.warmup", JSON.stringify({ success: true, durationMs, message: "Warmup sequence check completed" })]
  );
  return Response.json({ success: true, message: "Warmup sequence check completed" });
}
