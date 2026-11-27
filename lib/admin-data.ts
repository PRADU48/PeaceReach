import { pool } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { getOperationalToggles, getRegistrationMode, getSystemLoadSnapshot, setQueueProcessingPaused, setRegistrationMode, setSmtpSendsDisabled } from "@/lib/system-config";
import { runBillingReconciliation, adminAttachProviderSubscription, adminMarkManualPrepaid } from "@/lib/billing/service";
import { dbClient } from "@/lib/drizzle-client";
import { getComplianceOverview } from "@/lib/compliance";
import { getComplianceProfile, upsertComplianceProfile } from "@/lib/compliance-store";

export type HealthState = "Healthy" | "Warning" | "Critical";

function healthFromCounts(values: number[], warning = 1, critical = 10): HealthState {
  const max = Math.max(...values, 0);
  if (max >= critical) return "Critical";
  if (max >= warning) return "Warning";
  return "Healthy";
}

export async function getQueueSummary() {
  let counts = {
    due: 0,
    claimed: 0,
    failed: 0,
    recovered: 0,
    stuck: 0,
    processing: 0,
    skipped: 0,
    cancelled: 0
  };

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const { getLocalStoreQueueCounts } = await import("@/lib/local-store");
    counts = await getLocalStoreQueueCounts();
    const lastRecovery = await getLastRecoveryEvent();
    return {
      counts,
      health: healthFromCounts([counts.failed, counts.stuck], 1, 20),
      workerStatus: counts.processing > 0 ? "active" : "idle",
      lastRecovery
    };
  }

  try {
    const result = await pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'PENDING' AND "sendAt" <= now())::int AS due,
        COUNT(*) FILTER (WHERE status = 'PROCESSING')::int AS claimed,
        COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'PROCESSING' AND "updatedAt" <= now() - INTERVAL '15 minutes')::int AS stuck,
        COUNT(*) FILTER (WHERE status IN ('PENDING', 'PROCESSING'))::int AS processing,
        0::int AS skipped,
        COUNT(*) FILTER (WHERE status = 'CANCELED')::int AS cancelled
      FROM "EmailJob"`
    );

    const row = result.rows[0] ?? {};
    counts = {
      due: Number(row.due ?? 0),
      claimed: Number(row.claimed ?? 0),
      failed: Number(row.failed ?? 0),
      recovered: 0,
      stuck: Number(row.stuck ?? 0),
      processing: Number(row.processing ?? 0),
      skipped: 0,
      cancelled: Number(row.cancelled ?? 0)
    };
  } catch {
    try {
      const result = await pool.query(
        `SELECT
          COUNT(*) FILTER (WHERE status IN ('pending', 'scheduled') AND send_at <= now())::int AS due,
          COUNT(*) FILTER (WHERE status = 'sending')::int AS claimed,
          COUNT(*) FILTER (WHERE status IN ('failed', 'bounced'))::int AS failed,
          COUNT(*) FILTER (WHERE status = 'sending' AND locked_at <= now() - INTERVAL '15 minutes')::int AS stuck,
          COUNT(*) FILTER (WHERE status IN ('pending', 'scheduled', 'sending'))::int AS processing,
          COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
        FROM email_jobs`
      );

      const row = result.rows[0] ?? {};
      counts = {
        due: Number(row.due ?? 0),
        claimed: Number(row.claimed ?? 0),
        failed: Number(row.failed ?? 0),
        recovered: 0,
        stuck: Number(row.stuck ?? 0),
        processing: Number(row.processing ?? 0),
        skipped: Number(row.skipped ?? 0),
        cancelled: Number(row.cancelled ?? 0)
      };
    } catch {
      // Keep zeros if queue tables are unavailable.
    }
  }

  const lastRecovery = await getLastRecoveryEvent();
  if (lastRecovery?.result?.recoveredCount && Number.isFinite(lastRecovery.result.recoveredCount)) {
    counts.recovered = Number(lastRecovery.result.recoveredCount);
  }

  return {
    counts,
    health: healthFromCounts([counts.failed, counts.stuck], 1, 20),
    workerStatus: counts.processing > 0 ? "active" : "idle",
    lastRecovery
  };
}

async function getLastRecoveryEvent() {
  try {
    const result = await pool.query(
      `SELECT metadata, "createdAt"
       FROM "AdminAuditLog"
       WHERE action = 'queue.recovery.triggered'
       ORDER BY "createdAt" DESC
       LIMIT 1`
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }

    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      at: row.createdAt,
      result: (metadata.result ?? null) as Record<string, unknown> | null,
      error: (metadata.error ?? null) as string | null
    };
  } catch {
    return null;
  }
}

export async function runQueueRecovery() {
  const url = new URL("http://admin.local/api/cron/queue-recovery");
  const req = new Request(url.toString(), {
    method: "GET",
    headers: {
      authorization: `Bearer ${process.env.CRON_SECRET ?? ""}`
    }
  });
  const { GET } = await import("@/app/api/cron/queue-recovery/route");
  const response = await GET(req);
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : "Queue recovery failed");
  }
  return body;
}

export async function getBillingSummary() {
  const issues = await pool.query(
    `SELECT
      COUNT(*) FILTER (WHERE "providerSubscriptionId" IS NULL AND "currentPlanId" IS NOT NULL)::int AS missing_provider,
      COUNT(*) FILTER (WHERE "subscriptionMode" = 'manual_prepaid')::int AS manual_prepaid,
      COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active_count
     FROM "BillingSubscription"`
  ).catch(() => ({ rows: [{ missing_provider: 0, manual_prepaid: 0, active_count: 0 }] }));

  const issueRow = issues.rows[0] ?? {};
  const lastAudit = await pool.query(
    `SELECT metadata, "createdAt"
     FROM "AdminAuditLog"
     WHERE action = 'billing.reconciliation.triggered'
     ORDER BY "createdAt" DESC
     LIMIT 1`
  ).catch(() => ({ rows: [] as Array<Record<string, unknown>> }));

  const meta = (lastAudit.rows[0]?.metadata ?? {}) as Record<string, unknown>;
  const statusMismatchCountFromResult = Number(meta.statusMismatchCount ?? 0);
  const invalidProviderCountFromResult = Number(meta.invalidProviderSubscriptionIdCount ?? 0);
  const mismatchCount = statusMismatchCountFromResult + invalidProviderCountFromResult;
  return {
    lastRunAt: (lastAudit.rows[0]?.createdAt ?? null) as string | null,
    mismatches: mismatchCount,
    repairedCount: Number(meta.repaired ?? 0),
    failures: Array.isArray(meta.failures) ? meta.failures : [],
    missingProviderSubscriptionCount: Number(issueRow.missing_provider ?? 0),
    healthySubscriptions: Math.max(0, Number(issueRow.active_count ?? 0) - Number(issueRow.missing_provider ?? 0)),
    manualPrepaidCount: Number(issueRow.manual_prepaid ?? 0)
  };
}

export async function getCronSummary() {
  const cronJobs = [
    { name: "billing", eventType: "cron.billing" },
    { name: "webhooks", eventType: "cron.webhooks" },
    { name: "queue_recovery", eventType: "cron.queue_recovery" },
    { name: "worker", eventType: "cron.worker" }
  ];
  const staleMs = 1000 * 60 * 60 * 6;

  const rows = await pool
    .query(
      `SELECT "eventType", metadata, "createdAt"
       FROM "SystemEvent"
       WHERE "eventType" = ANY($1::text[])
         AND "createdAt" >= NOW() - INTERVAL '7 days'
       ORDER BY "createdAt" DESC, id DESC
       LIMIT 200`,
      [cronJobs.map((job) => job.eventType)]
    )
    .then((r) => r.rows)
    .catch(() => []);

  return cronJobs.map((job) => {
    const events = rows.filter((row) => row.eventType === job.eventType);
    const latest = events[0];

    const parseMetadata = (raw: unknown) => {
      if (!raw) return {};
      if (typeof raw === "object") return raw as Record<string, unknown>;
      if (typeof raw === "string") {
        try {
          return JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return {};
        }
      }
      return {};
    };

    const successEvent = events.find((event) => {
      const metadata = parseMetadata(event.metadata);
      return metadata.success === true;
    });
    const failedEvent = events.find((event) => {
      const metadata = parseMetadata(event.metadata);
      return metadata.success === false;
    });

    const latestMetadata = parseMetadata(latest?.metadata);
    const lastSuccessAt = (successEvent?.createdAt ?? null) as string | null;
    const lastFailureAt = (failedEvent?.createdAt ?? null) as string | null;
    const lastError = failedEvent ? String(parseMetadata(failedEvent.metadata).error ?? "unknown") : null;
    const durationMs = Number(latestMetadata.durationMs ?? 0);

    let status: HealthState = "Warning";
    if (lastFailureAt && (!lastSuccessAt || new Date(lastFailureAt).getTime() > new Date(lastSuccessAt).getTime())) {
      status = "Critical";
    } else if (lastSuccessAt) {
      const ageMs = Date.now() - new Date(lastSuccessAt).getTime();
      status = ageMs > staleMs ? "Warning" : "Healthy";
    }

    return {
      name: job.name,
      eventType: job.eventType,
      lastSuccessAt,
      lastFailureAt,
      lastError,
      durationMs,
      status
    };
  });
}

export async function getComplianceSummary() {
  const countRows = await pool
    .query(
      `SELECT
        COUNT(*) FILTER (WHERE "enforcementLevel" IN ('high', 'critical'))::int AS high_risk,
        COUNT(*) FILTER (WHERE "accountLocked" = true)::int AS locked,
        COUNT(*) FILTER (WHERE "sendingRestricted" = true)::int AS restricted
       FROM "ComplianceProfile"`
    )
    .then((r) => r.rows)
    .catch(() => [{ high_risk: 0, locked: 0, restricted: 0 }]);
  const row = countRows[0] ?? {};

  return {
    highRiskUsers: Number(row.high_risk ?? 0),
    lockedUsers: Number(row.locked ?? 0),
    restrictedUsers: Number(row.restricted ?? 0),
    health: healthFromCounts([Number(row.high_risk ?? 0), Number(row.locked ?? 0)], 1, 10)
  };
}

export async function getRecentAudit(limit = 25) {
  const result = await pool.query(
    `SELECT l.id, l.action, l."entityType", l."entityId", l.metadata, l."createdAt", u.email AS actor_email
     FROM "AdminAuditLog" l
     LEFT JOIN "User" u ON u.id = l."actorUserId"
     ORDER BY l."createdAt" DESC
     LIMIT $1`,
    [limit]
  );

  return result.rows.map((row) => {
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      actor: row.actor_email ?? metadata.actorEmail ?? "unknown",
      action: row.action,
      targetType: row.entityType,
      targetId: row.entityId,
      timestamp: row.createdAt,
      metadata,
      result: metadata.error ? "failure" : "success"
    };
  });
}

export async function getOverviewData() {
  const [registrationMode, toggles, load, queue, billing, cron, compliance, audit] = await Promise.all([
    getRegistrationMode(),
    getOperationalToggles(),
    getSystemLoadSnapshot(),
    getQueueSummary(),
    getBillingSummary(),
    getCronSummary(),
    getComplianceSummary(),
    getRecentAudit(10)
  ]);

  return {
    system: {
      registrationMode,
      queueProcessingPaused: toggles.queueProcessingPaused,
      smtpSendsDisabled: toggles.smtpSendsDisabled,
      load
    },
    queue,
    billing,
    cron,
    compliance,
    recentAudit: audit,
    chartMetrics: {
      queueCurrent: queue.counts,
      billingCurrent: {
        healthy: billing.healthySubscriptions,
        mismatched: billing.mismatches,
        manualPrepaid: billing.manualPrepaidCount,
        failed: billing.failures.length
      },
      cronCurrent: cron.map((item) => ({ name: item.name, durationMs: item.durationMs as number, status: item.status })),
      loadCurrent: {
        userCount: load.userCount,
        webhookBacklog: load.webhookBacklog,
        emailBacklog: load.emailBacklog,
        dbLatencyMs: load.dbLatencyMs ?? 0
      }
    }
  };
}

export async function updateSystemConfig(input: {
  registrationMode?: "OPEN" | "WAITLIST" | "CLOSED";
  queueProcessingPaused?: boolean;
  smtpSendsDisabled?: boolean;
  reason?: string;
}) {
  if (input.registrationMode) {
    await setRegistrationMode(input.registrationMode, input.reason);
  }
  if (typeof input.queueProcessingPaused === "boolean") {
    await setQueueProcessingPaused(input.queueProcessingPaused, input.reason);
  }
  if (typeof input.smtpSendsDisabled === "boolean") {
    await setSmtpSendsDisabled(input.smtpSendsDisabled, input.reason);
  }

  return {
    registrationMode: await getRegistrationMode(),
    ...(await getOperationalToggles()),
    load: await getSystemLoadSnapshot()
  };
}

export async function runBillingReconcile(limit = 50) {
  return runBillingReconciliation({ limit });
}

export async function attachProviderSubscription(input: {
  actorUserId: string;
  localSubscriptionId?: string;
  userId?: string;
  providerSubscriptionId: string;
}) {
  const localSubscriptionId = input.localSubscriptionId ?? (await resolveLatestSubscriptionIdForUser(input.userId));
  return adminAttachProviderSubscription({
    actorUserId: input.actorUserId,
    localSubscriptionId,
    providerSubscriptionId: input.providerSubscriptionId
  });
}

export async function markManualPrepaid(input: {
  actorUserId: string;
  localSubscriptionId?: string;
  userId?: string;
  manualEntitlementExpiresAt: string;
}) {
  const localSubscriptionId = input.localSubscriptionId ?? (await resolveLatestSubscriptionIdForUser(input.userId));
  return adminMarkManualPrepaid({
    actorUserId: input.actorUserId,
    localSubscriptionId,
    manualEntitlementExpiresAt: input.manualEntitlementExpiresAt
  });
}

async function resolveLatestSubscriptionIdForUser(userId?: string) {
  if (!userId) {
    throw new Error("Either localSubscriptionId or userId is required");
  }

  const result = await pool.query<{ id: string }>(
    `SELECT id
     FROM "BillingSubscription"
     WHERE "userId" = $1
     ORDER BY "updatedAt" DESC
     LIMIT 1`,
    [userId]
  );
  const subscriptionId = result.rows[0]?.id;
  if (!subscriptionId) {
    throw new Error("No billing subscription found for userId");
  }
  return subscriptionId;
}

export async function searchComplianceUser(query: string) {
  const normalized = query.trim().toLowerCase();
  const candidates = await dbClient.user.adminSearch({ query: normalized, take: 10 });

  const results = await Promise.all(
    candidates.slice(0, 5).map(async (user) => {
      const overview = await getComplianceOverview(user.id);
      return {
        userId: user.id,
        email: user.email,
        compliance: overview
      };
    })
  );

  return results;
}

export async function applyComplianceAction(input: {
  userId: string;
  action: "unlock" | "review" | "clear_restriction";
  reason?: string;
}) {
  const profile = await getComplianceProfile(input.userId);
  if (!profile) {
    throw new Error("Compliance profile not found for user");
  }

  const next = { ...profile };
  if (input.action === "unlock") {
    next.accountLocked = false;
    next.manualReviewRequired = false;
  }
  if (input.action === "review") {
    next.manualReviewRequired = false;
  }
  if (input.action === "clear_restriction") {
    next.sendingRestricted = false;
    next.accountLocked = false;
    next.manualReviewRequired = false;
    next.sendLimitOverride = null;
  }

  next.updatedAt = new Date().toISOString();
  next.lastEvaluatedAt = new Date().toISOString();
  next.reasonSummary = input.reason?.trim() || next.reasonSummary;

  await upsertComplianceProfile(next);
  return next;
}
