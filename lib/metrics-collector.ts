import { pool } from "@/lib/db";
import { recordMetric, recordDurationMetric } from "@/lib/telemetry";
import { logger } from "@/lib/logger";

export async function collectAndEmitOperationalMetrics() {
  try {
    // DB active connections (pg pool exposes totalCount/idleCount on Node runtime)
    const anyPool: any = pool as any;
    const totalConnections = typeof anyPool.totalCount === "number" ? anyPool.totalCount : null;
    const idleConnections = typeof anyPool.idleCount === "number" ? anyPool.idleCount : null;
    const waitingCount = typeof anyPool.waitingCount === "number" ? anyPool.waitingCount : null;

    if (totalConnections !== null) {
      await recordMetric({ category: "db", name: "connections.total", metricType: "gauge", value: totalConnections });
    }
    if (idleConnections !== null) {
      await recordMetric({ category: "db", name: "connections.idle", metricType: "gauge", value: idleConnections });
    }
    if (waitingCount !== null) {
      await recordMetric({ category: "db", name: "connections.waiting", metricType: "gauge", value: waitingCount });
    }

    // Webhook dead-letter count
    const webhookDeadRes = await pool.query(`SELECT COUNT(*)::text AS count FROM "WebhookProcessingState" WHERE status = 'DEAD'`);
    const webhookDead = Number(webhookDeadRes.rows[0]?.count ?? 0);
    await recordMetric({ category: "webhook", name: "dead.count", metricType: "gauge", value: webhookDead });

    // Email dead-letter count
    const emailDeadRes = await pool.query(`SELECT COUNT(*)::text AS count FROM "TransactionalEmailOutbox" WHERE status = 'DEAD'`);
    const emailDead = Number(emailDeadRes.rows[0]?.count ?? 0);
    await recordMetric({ category: "email", name: "dead.count", metricType: "gauge", value: emailDead });

    // Queue lease age: max age in ms since last heartbeat
    const leaseAgeRes = await pool.query(`SELECT EXTRACT(EPOCH FROM (NOW() - MAX("heartbeatAt"))) * 1000 AS max_age_ms FROM "QueueWorkerLease"`);
    const leaseAgeMs = leaseAgeRes.rows[0]?.max_age_ms ? Number(leaseAgeRes.rows[0].max_age_ms) : null;
    if (leaseAgeMs !== null) {
      await recordMetric({ category: "queue", name: "lease.max_age_ms", metricType: "gauge", value: leaseAgeMs });
    }

    return { webhookDead, emailDead, leaseAgeMs, totalConnections };
  } catch (err) {
    logger.warn("metrics.collect_failed", { error: String(err) });
    return null;
  }
}

export async function measureTaskDuration<T>(metric: { category: string; name: string }, task: () => Promise<T>) {
  return await recordDurationMetric({ category: metric.category, name: metric.name }, task as any);
}

export default collectAndEmitOperationalMetrics;
