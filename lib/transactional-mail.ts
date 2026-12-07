import nodemailer, { type Transporter } from "nodemailer";
import { ensureRegistrationGuardrails, FREE_TIER_LIMITS, getOperationalToggles } from "@/lib/system-config";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { recordMetric } from "@/lib/telemetry";

function getTrimmedEnv(name: string) {
  return process.env[name]?.trim();
}

export function isTransactionalEmailConfigured() {
  return Boolean(
    getTrimmedEnv("TRANSACTIONAL_SMTP_HOST") &&
      Number(getTrimmedEnv("TRANSACTIONAL_SMTP_PORT") || "0") > 0 &&
      getTrimmedEnv("TRANSACTIONAL_SMTP_USERNAME") &&
      getTrimmedEnv("TRANSACTIONAL_SMTP_PASSWORD") &&
      getTrimmedEnv("TRANSACTIONAL_FROM_EMAIL")
  );
}

function getTransactionalConfig() {
  const host = getTrimmedEnv("TRANSACTIONAL_SMTP_HOST");
  const port = Number(getTrimmedEnv("TRANSACTIONAL_SMTP_PORT") || "0");
  const username = getTrimmedEnv("TRANSACTIONAL_SMTP_USERNAME");
  const password = getTrimmedEnv("TRANSACTIONAL_SMTP_PASSWORD");
  const fromEmail = getTrimmedEnv("TRANSACTIONAL_FROM_EMAIL");
  const secure = getTrimmedEnv("TRANSACTIONAL_SMTP_SECURE") === "true" || port === 465;

  if (!isTransactionalEmailConfigured() || !host || !port || !username || !password || !fromEmail) {
    throw new Error(
      "Transactional email is not configured. Set TRANSACTIONAL_SMTP_HOST, TRANSACTIONAL_SMTP_PORT, TRANSACTIONAL_SMTP_USERNAME, TRANSACTIONAL_SMTP_PASSWORD, and TRANSACTIONAL_FROM_EMAIL."
    );
  }

  return {
    host,
    port,
    secure,
    username,
    password,
    fromEmail
  };
}

import { randomUUID } from "crypto";
import { dbClient } from "@/lib/drizzle-client";
import { isDemoEmailSendDisabled } from "@/lib/demo-config";

/**
 * Enqueue an email into the outbox.  This is the ONLY call sites should make
 * from inside billing / webhook transactions — it never throws SMTP errors and
 * never blocks the parent commit.
 */
export async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  if (isDemoEmailSendDisabled()) {
    return `demo_blocked_${randomUUID()}`;
  }

  const id = `txm_${randomUUID()}`;
  await dbClient.$queryRaw`
    INSERT INTO "TransactionalEmailOutbox" (
      id, "toEmail", subject, text, html, status, attempts, "createdAt", "updatedAt"
    ) VALUES (
      ${id}, ${input.to}, ${input.subject}, ${input.text}, ${input.html || null}, 'PENDING', 0, NOW(), NOW()
    )
  `;
  return id;
}

/**
 * Section 5 — Fully event-driven email outbox processor.
 *
 * Claim pattern mirrors the webhook processor:
 *   - status IN ('PENDING','FAILED') → eligible
 *   - status = 'SENDING' AND lockedAt < NOW()-5min → stale SENDING reclaimed
 *
 * Email never throws inside the billing transaction.  Only this function
 * touches SMTP.  Crash before SENT? lockedAt expires → next worker re-sends.
 */
export async function processTransactionalEmailOutbox(opts?: { limit?: number }) {
  const toggles = await getOperationalToggles();
  if (toggles.queueProcessingPaused || toggles.smtpSendsDisabled) {
    return { processed: 0, sent: 0, failed: 0, skipped: toggles.smtpSendsDisabled ? "smtp_disabled" : "queue_paused" };
  }

  const limit = Math.max(1, Math.min(opts?.limit ?? FREE_TIER_LIMITS.OUTBOX_PUMP_LIMIT, FREE_TIER_LIMITS.OUTBOX_PUMP_LIMIT));

  // Atomic claim: also re-claim stale SENDING rows that outlived their lock window
  const jobs = await dbClient.$queryRaw`
    UPDATE "TransactionalEmailOutbox"
    SET
      status     = 'SENDING',
      "lockedAt" = NOW(),
      attempts   = attempts + 1,
      "updatedAt" = NOW()
    WHERE id IN (
      SELECT id FROM "TransactionalEmailOutbox"
      WHERE (status IN ('PENDING', 'FAILED')
             AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW()))
         OR (status = 'SENDING'
             AND "lockedAt" < NOW() - INTERVAL '5 minutes')
      ORDER BY "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *;
  `;

  const jobsArray: any[] = Array.isArray(jobs) ? jobs : [];
  if (jobsArray.length === 0) return { processed: 0, sent: 0, failed: 0 };

  if (jobsArray.length > 0) {
    await ensureRegistrationGuardrails();
  }

  let sent = 0;
  let failed = 0;

  let config: ReturnType<typeof getTransactionalConfig> | null = null;
  let transporter: Transporter | null = null;
  try {
    config = getTransactionalConfig();
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.username, pass: config.password },
      pool: true,
      maxConnections: 1,
      maxMessages: 100,
      // Fail-fast timeouts
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000
    });
  } catch (_err: any) {
    // SMTP not configured — release all back to FAILED so they can be retried
    for (const job of jobsArray) {
      await dbClient.$queryRaw`
        UPDATE "TransactionalEmailOutbox"
        SET status = 'FAILED',
            "lastError" = 'SMTP config missing',
            "nextAttemptAt" = NOW() + INTERVAL '10 minutes',
            "updatedAt" = NOW()
        WHERE id = ${job.id}
      `;
    }
    return { processed: jobsArray.length, sent: 0, failed: jobsArray.length };
  }

  try {
    for (const job of jobsArray) {
      try {
        await transporter!.sendMail({
          from: config!.fromEmail,
          to: job.toEmail,
          subject: job.subject,
          text: job.text,
          html: job.html ?? undefined
        });

        // Mark SENT — no further retry possible
        await dbClient.$queryRaw`
          UPDATE "TransactionalEmailOutbox"
          SET status = 'SENT', "updatedAt" = NOW()
          WHERE id = ${job.id}
        `;
        sent++;
      } catch (err: any) {
        const attempts = job.attempts ?? 1; // already incremented in the claim UPDATE
        const isDead = attempts >= 5;
        const nextStatus = isDead ? "DEAD" : "FAILED";
        const delayMins = Math.min(60, Math.pow(2, attempts)); // 2,4,8,16,32,60

        // Structured logging and metric about SMTP failure
        logger.warn("smtp.send_failed", {
          jobId: job.id,
          to: job.toEmail,
          attempts,
          host: config?.host,
          error: err?.message ?? String(err)
        });

        // Record a metric for failures and for provider degradation signals
        try {
          await recordMetric({ category: "smtp", name: "send.failure", metricType: "counter", value: 1, tags: { host: config?.host } });
        } catch {
          /* best-effort */
        }

        await dbClient.$queryRaw`
          UPDATE "TransactionalEmailOutbox"
          SET
            status         = ${nextStatus},
            "lastError"    = ${err.message},
            "nextAttemptAt" = NOW() + (${String(delayMins)}::text || ' minutes')::interval,
            "updatedAt"    = NOW()
          WHERE id = ${job.id}
        `;

        failed++;
      }
    }
  } finally {
    if (transporter) {
      transporter.close();
    }
  }

  return { processed: jobsArray.length, sent, failed };
}

export async function cleanupTransactionalEmailOutbox(opts?: { retentionDays?: number }) {
  const retentionDays = opts?.retentionDays ?? 7;
  const deleted = await pool.query<{ count: string }>(
    `WITH deleted_jobs AS (
       DELETE FROM "TransactionalEmailOutbox"
       WHERE status IN ('SENT', 'DEAD')
         AND "updatedAt" < NOW() - ($1::text || ' days')::interval
       RETURNING id
     )
     SELECT COUNT(*)::text AS count FROM deleted_jobs`,
    [String(retentionDays)]
  );

  const count = Number(deleted.rows[0]?.count ?? 0);
  if (count > 0) {
    logger.info("queue.email_cleanup", {
      deleted: count,
      retentionDays
    });
  }

  return count;
}
