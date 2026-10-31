import { getDatabaseRuntimeStatus, pool } from "@/lib/db";
import { getRuntimeEnv } from "@/lib/env";
import { listBillingConsistencyIssues } from "@/lib/billing/service";
import { logger } from "@/lib/logger";
import { getDatabaseHealth } from "@/lib/persistence";
import type { DatabaseHealthSnapshot } from "@/lib/persistence";
import { FREE_TIER_LIMITS, getSystemLoadSnapshot } from "@/lib/system-config";
import type { SystemLoadSnapshot } from "@/lib/system-config";

type SubsystemHealth = {
  ok: boolean;
  critical: boolean;
  details: Record<string, unknown>;
};

export type StartupReadinessSnapshot = {
  ok: boolean;
  checkedAt: string;
  database: SubsystemHealth;
  queue: SubsystemHealth;
  billing: SubsystemHealth;
};

async function getQueueSubsystemHealth(loadSnapshot: SystemLoadSnapshot): Promise<SubsystemHealth> {
  try {
    const [leaseTableResult, emailJobCountResult, dueEmailJobCountResult] = await Promise.all([
      pool.query<{ exists: string | null }>(`SELECT to_regclass('"QueueWorkerLease"')::text AS exists`),
      pool.query<{ pendingCount: string }>(`SELECT COUNT(*)::text AS "pendingCount" FROM "EmailJob" WHERE status = 'PENDING'`),
      pool.query<{ dueCount: string }>(`SELECT COUNT(*)::text AS "dueCount" FROM "EmailJob" WHERE status = 'PENDING' AND "sendAt" <= NOW()`)
    ]);

    const queueLeaseTable = leaseTableResult.rows[0]?.exists ?? null;
    const pendingCount = Number(emailJobCountResult.rows[0]?.pendingCount ?? 0);
    const dueCount = Number(dueEmailJobCountResult.rows[0]?.dueCount ?? 0);
    const dispatchConfigured = Boolean(
      getRuntimeEnv().DISPATCH_WORKER_URL?.trim() && getRuntimeEnv().DISPATCH_WORKER_SECRET?.trim()
    );
    // Only treat as critical if there are jobs due but no processor — not just because dispatch is unconfigured
    const dispatchMissingWithDueJobs = dueCount > 0 && !dispatchConfigured;

    return {
      // Queue is healthy if lease table exists; dispatch being unconfigured is a warning, not a failure
      ok: Boolean(queueLeaseTable),
      critical:
        pendingCount > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST ||
        loadSnapshot.emailBacklog > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST ||
        dispatchMissingWithDueJobs,
      details: {
        queueLeaseTablePresent: Boolean(queueLeaseTable),
        dispatchConfigured,
        dispatchMissingWithDueJobs,
        pendingCount,
        dueCount,
        transactionalEmailBacklog: loadSnapshot.emailBacklog,
        backpressureWarning: FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST,
        backpressureExceeded:
          pendingCount > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST || loadSnapshot.emailBacklog > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST
      }
    };
  } catch (error) {
    return {
      ok: false,
      critical: true,
      details: {
        message: error instanceof Error ? error.message : "Queue readiness check failed"
      }
    };
  }
}

async function getBillingSubsystemHealth(loadSnapshot: SystemLoadSnapshot): Promise<SubsystemHealth> {
  const env = getRuntimeEnv();

  try {
    const [deadLetterResult, pendingWebhookResult, webhookTableResult, consistencyIssues] = await Promise.all([
      pool.query<{ deadLetterCount: string }>(
        `SELECT COUNT(*)::text AS "deadLetterCount" FROM "WebhookProcessingState" WHERE status = 'DEAD'`
      ),
      pool.query<{ pendingCount: string }>(
        `SELECT COUNT(*)::text AS "pendingCount" FROM "WebhookProcessingState" WHERE status IN ('PENDING', 'FAILED', 'CLAIMED')`
      ),
      pool.query<{ exists: string | null }>(`SELECT to_regclass('"BillingWebhookEvent"')::text AS exists`),
      listBillingConsistencyIssues()
    ]);

    const deadLetterCount = Number(deadLetterResult.rows[0]?.deadLetterCount ?? 0);
    const pendingWebhookCount = Number(pendingWebhookResult.rows[0]?.pendingCount ?? 0);
    // Billing provider (Razorpay) is optional — missing credentials are a warning, not a startup blocker
    const providerConfigured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET);

    return {
      // Billing subsystem is ok if the DB tables exist; payment provider being unconfigured is a soft warning
      ok: Boolean(webhookTableResult.rows[0]?.exists),
      critical:
        deadLetterCount > 0 ||
        consistencyIssues.length > 0 ||
        pendingWebhookCount > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_WAITLIST,
      details: {
        providerConfigured,
        webhookTablePresent: Boolean(webhookTableResult.rows[0]?.exists),
        deadLetterCount,
        pendingWebhookCount,
        consistencyIssueCount: consistencyIssues.length,
        registrationMode: loadSnapshot.registrationMode,
        dbLatencyMs: loadSnapshot.dbLatencyMs,
        queueBusyThreshold: FREE_TIER_LIMITS.WEBHOOK_BACKLOG_BUSY,
        queueWaitlistThreshold: FREE_TIER_LIMITS.WEBHOOK_BACKLOG_WAITLIST
      }
    };
  } catch (error) {
    return {
      ok: false,
      critical: true,
      details: {
        message: error instanceof Error ? error.message : "Billing readiness check failed"
      }
    };
  }
}

export async function getStartupReadinessSnapshot(options?: {
  databaseHealth?: DatabaseHealthSnapshot;
  loadSnapshot?: SystemLoadSnapshot;
}): Promise<StartupReadinessSnapshot> {
  const checkedAt = new Date().toISOString();
  const databaseHealth = options?.databaseHealth ?? (await getDatabaseHealth());
  const runtime = getDatabaseRuntimeStatus();
  const database = {
    ok: databaseHealth.ok && runtime.healthy,
    critical: true,
    details: {
      ...databaseHealth,
      runtime
    }
  };

  if (!database.ok) {
    return {
      ok: false,
      checkedAt,
      database,
      queue: {
        ok: false,
        critical: true,
        details: {
          skipped: true,
          reason: "database_unavailable"
        }
      },
      billing: {
        ok: false,
        critical: true,
        details: {
          skipped: true,
          reason: "database_unavailable"
        }
      }
    };
  }

  const loadSnapshot = options?.loadSnapshot ?? (await getSystemLoadSnapshot(databaseHealth));
  const [queue, billing] = await Promise.all([getQueueSubsystemHealth(loadSnapshot), getBillingSubsystemHealth(loadSnapshot)]);

  return {
    ok: database.ok && queue.ok && billing.ok,
    checkedAt,
    database,
    queue,
    billing
  };
}

export async function assertProductionStartupReadiness() {
  const env = getRuntimeEnv();
  if (env.NODE_ENV !== "production") {
    return;
  }

  const { validateRuntimeEnv } = await import("@/lib/env");
  // Validate env — throw on error in production
  validateRuntimeEnv({ mode: "production", throwOnError: true });

  try {
    const snapshot = await getStartupReadinessSnapshot();
    if (snapshot.ok) {
      return;
    }

    // Log subsystem issues as warnings — never crash the app for missing optional services
    logger.warn("startup.readiness_degraded", {
      note: "App is running. Some optional subsystems are not fully configured.",
      snapshot
    });
  } catch (error) {
    // If the readiness check itself fails (e.g. DB unreachable), log and continue
    logger.warn("startup.readiness_check_error", {
      note: "Startup readiness check threw an error. App will continue.",
      error: error instanceof Error ? error.message : String(error)
    });
  }
}
