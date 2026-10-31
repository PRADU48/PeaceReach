import { pool } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { getDatabaseHealth } from "@/lib/persistence";
import { recordMetric } from "@/lib/telemetry";
import { logger } from "@/lib/logger";
import type { DatabaseHealthSnapshot } from "@/lib/persistence";

export const REGISTRATION_MODE = {
  OPEN: "OPEN",
  WAITLIST: "WAITLIST",
  CLOSED: "CLOSED"
} as const;

export type RegistrationMode = (typeof REGISTRATION_MODE)[keyof typeof REGISTRATION_MODE];

export const FREE_TIER_LIMITS = {
  USER_CAP: 50, // Hard beta limit
  WEBHOOK_PUMP_LIMIT: 2,
  OUTBOX_PUMP_LIMIT: 2,
  WEBHOOK_BACKLOG_BUSY: 10,
  WEBHOOK_BACKLOG_WAITLIST: 20,
  WEBHOOK_BACKLOG_REJECT_NEW: 40,
  EMAIL_BACKLOG_WAITLIST: 50,
  EMAIL_BACKLOG_CRITICAL: 75,
  DB_BUSY_LATENCY_MS: 800
} as const;

type CountRow = {
  count: string;
};

export type SystemLoadSnapshot = {
  registrationMode: RegistrationMode;
  queueProcessingPaused: boolean;
  smtpSendsDisabled: boolean;
  userCount: number;
  webhookBacklog: number;
  emailBacklog: number;
  dbLatencyMs: number | null;
  dbHealthy: boolean;
};

export type WebhookIngressPolicy = {
  allowed: boolean;
  acceptCriticalOnly: boolean;
  reason: string | null;
  snapshot: SystemLoadSnapshot;
};

const lastLoggedStates = new Map<string, string>();
let systemConfigSchemaEnsured: Promise<void> | null = null;

function logStateOnce(key: string, payload: Record<string, unknown>, level: "info" | "warn" = "warn") {
  const fingerprint = JSON.stringify(payload);
  if (lastLoggedStates.get(key) === fingerprint) {
    return;
  }

  lastLoggedStates.set(key, fingerprint);
  logger[level](key, payload);
}

async function ensureSystemConfigSchema() {
  if (!systemConfigSchemaEnsured) {
    systemConfigSchemaEnsured = (async () => {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS system_config (
          id integer PRIMARY KEY CHECK (id = 1),
          registration_mode text NOT NULL DEFAULT 'OPEN' CHECK (registration_mode IN ('OPEN', 'WAITLIST', 'CLOSED')),
          updated_at timestamptz NOT NULL DEFAULT now()
        )`
      );
      await pool.query(`ALTER TABLE system_config ADD COLUMN IF NOT EXISTS queue_processing_paused boolean NOT NULL DEFAULT false`);
      await pool.query(`ALTER TABLE system_config ADD COLUMN IF NOT EXISTS smtp_sends_disabled boolean NOT NULL DEFAULT false`);
    })().catch((error) => {
      systemConfigSchemaEnsured = null;
      throw error;
    });
  }

  await systemConfigSchemaEnsured;
}

async function ensureSystemConfigRow() {
  await ensureSystemConfigSchema();
  await pool.query(
    `INSERT INTO system_config (id, registration_mode, queue_processing_paused, smtp_sends_disabled, updated_at)
     VALUES (1, 'OPEN', false, false, NOW())
     ON CONFLICT (id) DO NOTHING`
  );
}

export async function getRegistrationMode(): Promise<RegistrationMode> {
  await ensureSystemConfigRow();
  const result = await pool.query<{ registration_mode: RegistrationMode }>(
    `SELECT registration_mode FROM system_config WHERE id = 1 LIMIT 1`
  );

  return result.rows[0]?.registration_mode ?? REGISTRATION_MODE.OPEN;
}

export async function setRegistrationMode(mode: RegistrationMode, reason?: string) {
  await ensureSystemConfigRow();
  const previousMode = await getRegistrationMode();
  await pool.query(
    `UPDATE system_config
     SET registration_mode = $1, updated_at = NOW()
     WHERE id = 1`,
    [mode]
  );

  logStateOnce("waitlist.activation", {
    previousMode,
    mode,
    reason: reason ?? "unspecified"
  }, mode === REGISTRATION_MODE.WAITLIST ? "warn" : "info");

  await recordMetric({
    category: "system",
    name: "registration_mode.changed",
    tags: {
      mode,
      reason: reason ?? "unspecified"
    }
  });
}

export async function getOperationalToggles() {
  await ensureSystemConfigRow();
  const result = await pool.query<{
    queue_processing_paused: boolean;
    smtp_sends_disabled: boolean;
  }>(
    `SELECT queue_processing_paused, smtp_sends_disabled
     FROM system_config
     WHERE id = 1
     LIMIT 1`
  );

  return {
    queueProcessingPaused: Boolean(result.rows[0]?.queue_processing_paused),
    smtpSendsDisabled: Boolean(result.rows[0]?.smtp_sends_disabled)
  };
}

export async function setQueueProcessingPaused(paused: boolean, reason?: string) {
  await ensureSystemConfigRow();
  await pool.query(
    `UPDATE system_config
     SET queue_processing_paused = $1, updated_at = NOW()
     WHERE id = 1`,
    [paused]
  );

  await recordMetric({
    category: "system",
    name: "queue_processing_paused.changed",
    tags: {
      paused,
      reason: reason ?? "owner_action"
    }
  });
}

export async function setSmtpSendsDisabled(disabled: boolean, reason?: string) {
  await ensureSystemConfigRow();
  await pool.query(
    `UPDATE system_config
     SET smtp_sends_disabled = $1, updated_at = NOW()
     WHERE id = 1`,
    [disabled]
  );

  await recordMetric({
    category: "system",
    name: "smtp_sends_disabled.changed",
    tags: {
      disabled,
      reason: reason ?? "owner_action"
    }
  });
}

export async function getTotalUserCount() {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const { getLocalStoreUsersCount } = await import("@/lib/local-store");
    return getLocalStoreUsersCount();
  }
  const result = await pool.query<CountRow>(`SELECT COUNT(*)::text AS count FROM "User"`);
  return Number(result.rows[0]?.count ?? 0);
}

export async function getWebhookBacklogCount() {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return 0;
  }
  const result = await pool.query<CountRow>(
    `SELECT COUNT(*)::text AS count
     FROM "WebhookProcessingState"
     WHERE status IN ('PENDING', 'FAILED', 'CLAIMED')`
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function getEmailBacklogCount() {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return 0;
  }
  const result = await pool.query<CountRow>(
    `SELECT COUNT(*)::text AS count
     FROM "TransactionalEmailOutbox"
     WHERE status IN ('PENDING', 'FAILED', 'SENDING')`
  );
  return Number(result.rows[0]?.count ?? 0);
}

export async function getSystemLoadSnapshot(databaseHealth?: DatabaseHealthSnapshot): Promise<SystemLoadSnapshot> {
  const dbHealth = databaseHealth ?? (await getDatabaseHealth());

  if (!dbHealth.ok) {
    if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
      const userCount = await getTotalUserCount();
      return {
        registrationMode: REGISTRATION_MODE.OPEN,
        queueProcessingPaused: false,
        smtpSendsDisabled: false,
        userCount,
        webhookBacklog: 0,
        emailBacklog: 0,
        dbLatencyMs: 0,
        dbHealthy: true
      };
    }
    return {
      registrationMode: REGISTRATION_MODE.WAITLIST,
      queueProcessingPaused: true,
      smtpSendsDisabled: true,
      userCount: 0,
      webhookBacklog: 0,
      emailBacklog: 0,
      dbLatencyMs: dbHealth.latencyMs,
      dbHealthy: false
    };
  }

  const [registrationMode, toggles, userCount, webhookBacklog, emailBacklog] = await Promise.all([
    getRegistrationMode(),
    getOperationalToggles(),
    getTotalUserCount(),
    getWebhookBacklogCount(),
    getEmailBacklogCount()
  ]);

  return {
    registrationMode,
    queueProcessingPaused: toggles.queueProcessingPaused,
    smtpSendsDisabled: toggles.smtpSendsDisabled,
    userCount,
    webhookBacklog,
    emailBacklog,
    dbLatencyMs: dbHealth.latencyMs,
    dbHealthy: true
  };
}

export async function ensureRegistrationGuardrails(snapshot?: SystemLoadSnapshot) {
  const current = snapshot ?? (await getSystemLoadSnapshot());

  if (current.registrationMode === REGISTRATION_MODE.CLOSED) {
    logStateOnce("registration.mode_closed", {
      registrationMode: current.registrationMode
    });
    return current;
  }

  if (!current.dbHealthy) {
    logStateOnce("db.degradation", {
      dbHealthy: current.dbHealthy,
      dbLatencyMs: current.dbLatencyMs,
      registrationMode: current.registrationMode
    });
  }

  if (current.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_BUSY) {
    logStateOnce("queue.scale.webhook", {
      webhookBacklog: current.webhookBacklog,
      busyThreshold: FREE_TIER_LIMITS.WEBHOOK_BACKLOG_BUSY,
      waitlistThreshold: FREE_TIER_LIMITS.WEBHOOK_BACKLOG_WAITLIST
    });
  }

  if (current.emailBacklog > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST) {
    logStateOnce("queue.scale.email", {
      emailBacklog: current.emailBacklog,
      waitlistThreshold: FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST
    });
  }

  if (
    current.userCount >= FREE_TIER_LIMITS.USER_CAP ||
    current.emailBacklog > FREE_TIER_LIMITS.EMAIL_BACKLOG_WAITLIST ||
    current.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_WAITLIST ||
    !current.dbHealthy
  ) {
    if (current.registrationMode === REGISTRATION_MODE.OPEN) {
      await setRegistrationMode(REGISTRATION_MODE.WAITLIST, "free_tier_guardrail");
      return {
        ...current,
        registrationMode: REGISTRATION_MODE.WAITLIST
      };
    }
  }

  return current;
}

export async function getSignupAvailability() {
  const snapshot = await ensureRegistrationGuardrails();
  const waitlistActive =
    snapshot.registrationMode !== REGISTRATION_MODE.OPEN ||
    snapshot.userCount >= FREE_TIER_LIMITS.USER_CAP;

  return {
    allowed: !waitlistActive,
    reason: waitlistActive ? "Waitlist active" : null,
    snapshot
  };
}

export async function getCheckoutAvailability() {
  const snapshot = await ensureRegistrationGuardrails();
  const criticalOverload =
    snapshot.registrationMode === REGISTRATION_MODE.CLOSED ||
    snapshot.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_WAITLIST ||
    snapshot.emailBacklog > FREE_TIER_LIMITS.EMAIL_BACKLOG_CRITICAL ||
    !snapshot.dbHealthy;
  const busy =
    criticalOverload ||
    snapshot.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_BUSY ||
    (snapshot.dbLatencyMs !== null && snapshot.dbLatencyMs > FREE_TIER_LIMITS.DB_BUSY_LATENCY_MS);

  return {
    allowed: !busy,
    status: criticalOverload ? "maintenance" : busy ? "busy" : "open",
    snapshot
  };
}

export async function getWebhookIngressPolicy(isCriticalEvent = false): Promise<WebhookIngressPolicy> {
  const snapshot = await ensureRegistrationGuardrails();

  if (!snapshot.dbHealthy) {
    return {
      allowed: false,
      acceptCriticalOnly: false,
      reason: "db_unhealthy",
      snapshot
    };
  }

  if (snapshot.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_REJECT_NEW && !isCriticalEvent) {
    logStateOnce("queue.scale.webhook_rejecting", {
      webhookBacklog: snapshot.webhookBacklog,
      rejectThreshold: FREE_TIER_LIMITS.WEBHOOK_BACKLOG_REJECT_NEW,
      isCriticalEvent
    });
    return {
      allowed: false,
      acceptCriticalOnly: true,
      reason: "critical_payment_events_only",
      snapshot
    };
  }

  return {
    allowed: true,
    acceptCriticalOnly: snapshot.webhookBacklog > FREE_TIER_LIMITS.WEBHOOK_BACKLOG_REJECT_NEW,
    reason: null,
    snapshot
  };
}
