import { processWebhookQueue } from "@/lib/billing/service";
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
    return Response.json({ success: true, result: { processed: 0, skipped: "local_dev" }, mode: "local_dev" });
  }

  logger.info("cron.webhook_processing_started");
  try {
    const result = await processWebhookQueue({ limit: 5 });
    const durationMs = Date.now() - startedAt;
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [randomUUID(), "cron.webhooks", JSON.stringify({ success: true, durationMs, result })]
    );
    logger.info("cron.webhook_processing_completed", { result });
    return Response.json({ success: true, result });
  } catch (error: any) {
    const durationMs = Date.now() - startedAt;
    await pool.query(
      `INSERT INTO "SystemEvent" (id, "eventType", "userId", metadata, "createdAt")
       VALUES ($1, $2, NULL, $3, NOW())`,
      [randomUUID(), "cron.webhooks", JSON.stringify({ success: false, durationMs, error: error.message || String(error) })]
    );
    logger.error("cron.webhook_processing_failed", { error: error.message || String(error) });
    return Response.json({ error: error.message || String(error) }, { status: 500 });
  }
}
