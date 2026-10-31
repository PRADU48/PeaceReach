/**
 * Part 2/3 — Background monitors for stuck CLAIMED rows and zombie detection.
 *
 * Invariant: No row can remain CLAIMED > 5 min without being reclaimed or alerted.
 *
 * This module provides:
 *   1. Webhook CLAIMED monitor — detects stuck webhook processing states
 *   2. Email outbox SENDING monitor — detects stuck email sends
 *   3. Sentry alerting for all violations
 */

import { dbClient } from "@/lib/drizzle-client";
import { safeCaptureMessage } from "@/lib/sentry-safe";
import { logger } from "@/lib/logger";

export interface MonitorResult {
  checked: number;
  stuck: number;
  alerted: boolean;
}

/**
 * Detect webhook processing states stuck in CLAIMED for > 5 minutes.
 * Emits Sentry alert for each violation.
 */
export async function monitorStuckWebhookClaims(): Promise<MonitorResult> {
  const stuckRows = await dbClient.$queryRaw`
    SELECT id, "eventId", "lockedAt", "attemptCount"
    FROM "WebhookProcessingState"
    WHERE status = 'CLAIMED'
      AND "lockedAt" < NOW() - INTERVAL '5 minutes'
    ORDER BY "lockedAt" ASC
    LIMIT 100
  `;

  const rows = Array.isArray(stuckRows) ? stuckRows : [];

  if (rows.length > 0) {
    safeCaptureMessage(
      `[BILLING ALERT] ${rows.length} webhook processing states stuck in CLAIMED > 5 min`,
      {
        level: "error",
        extra: {
          count: rows.length,
          oldestLockedAt: rows[0]?.lockedAt,
          stuckIds: rows.map((r: any) => r.id).slice(0, 10),
        },
      }
    );

    logger.error("billing.monitor.stuck_webhook_claims", {
      count: rows.length,
      stuckIds: rows.map((r: any) => r.id),
    });
  }

  return {
    checked: 1,
    stuck: rows.length,
    alerted: rows.length > 0,
  };
}

/**
 * Detect email outbox rows stuck in SENDING for > 5 minutes.
 */
export async function monitorStuckEmailSends(): Promise<MonitorResult> {
  const stuckRows = await dbClient.$queryRaw`
    SELECT id, "toEmail", "lockedAt", attempts
    FROM "TransactionalEmailOutbox"
    WHERE status = 'SENDING'
      AND "lockedAt" < NOW() - INTERVAL '5 minutes'
    ORDER BY "lockedAt" ASC
    LIMIT 100
  `;

  const rows = Array.isArray(stuckRows) ? stuckRows : [];

  if (rows.length > 0) {
    safeCaptureMessage(
      `[EMAIL ALERT] ${rows.length} email outbox rows stuck in SENDING > 5 min`,
      {
        level: "error",
        extra: {
          count: rows.length,
          oldestLockedAt: rows[0]?.lockedAt,
          stuckIds: rows.map((r: any) => r.id).slice(0, 10),
        },
      }
    );

    logger.error("billing.monitor.stuck_email_sends", {
      count: rows.length,
    });
  }

  return {
    checked: 1,
    stuck: rows.length,
    alerted: rows.length > 0,
  };
}

/**
 * Detect DEAD webhook events that were never successfully processed.
 */
export async function monitorDeadLetterWebhooks(): Promise<MonitorResult> {
  const deadRows = await dbClient.$queryRaw`
    SELECT id, "eventId", "attemptCount", "updatedAt"
    FROM "WebhookProcessingState"
    WHERE status = 'DEAD'
      AND "updatedAt" > NOW() - INTERVAL '24 hours'
    ORDER BY "updatedAt" DESC
    LIMIT 50
  `;

  const rows = Array.isArray(deadRows) ? deadRows : [];

  if (rows.length > 0) {
    safeCaptureMessage(
      `[BILLING CRITICAL] ${rows.length} dead-lettered webhooks in last 24h`,
      {
        level: "fatal",
        extra: {
          count: rows.length,
          deadIds: rows.map((r: any) => r.id).slice(0, 10),
        },
      }
    );
  }

  return {
    checked: 1,
    stuck: rows.length,
    alerted: rows.length > 0,
  };
}

/**
 * Run all monitors. Intended to be called by a cron job or health check.
 */
export async function runAllMonitors(): Promise<{
  webhookClaims: MonitorResult;
  emailSends: MonitorResult;
  deadLetters: MonitorResult;
}> {
  const [webhookClaims, emailSends, deadLetters] = await Promise.all([
    monitorStuckWebhookClaims(),
    monitorStuckEmailSends(),
    monitorDeadLetterWebhooks(),
  ]);

  return { webhookClaims, emailSends, deadLetters };
}
