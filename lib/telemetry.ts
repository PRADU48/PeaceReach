import { randomUUID } from "crypto";
import { getDatabaseRuntimeStatus, isDatabaseHealthy, pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getCorrelationId, getRequestContext } from "@/lib/request-context";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";

export type MetricType = "counter" | "gauge" | "histogram";

const TELEMETRY_BREAKER_ERRORS = Number(process.env.TELEMETRY_BREAKER_ERRORS ?? 8);
const TELEMETRY_BREAKER_OPEN_MS = Number(process.env.TELEMETRY_BREAKER_OPEN_MS ?? 30_000);

const telemetryCircuitState: {
  failures: number;
  openUntil: number | null;
  lastErrorMessage: string | null;
} = {
  failures: 0,
  openUntil: null,
  lastErrorMessage: null
};

function isTelemetryBreakerOpen() {
  return typeof telemetryCircuitState.openUntil === "number" && telemetryCircuitState.openUntil > Date.now();
}

function openTelemetryBreaker(error: unknown) {
  telemetryCircuitState.failures += 1;
  telemetryCircuitState.lastErrorMessage = error instanceof Error ? error.message : String(error);

  if (telemetryCircuitState.failures >= TELEMETRY_BREAKER_ERRORS) {
    telemetryCircuitState.openUntil = Date.now() + TELEMETRY_BREAKER_OPEN_MS;
  }
}

function closeTelemetryBreaker() {
  telemetryCircuitState.failures = 0;
  telemetryCircuitState.openUntil = null;
  telemetryCircuitState.lastErrorMessage = null;
}

export async function recordMetric(input: {
  category: string;
  name: string;
  metricType?: MetricType;
  value?: number;
  unit?: string | null;
  tags?: Record<string, unknown>;
  request?: Request;
  requestId?: string | null;
  correlationId?: string | null;
}) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return;
  }

  if (
    process.env.NODE_ENV === "test" &&
    !process.env.DATABASE_URL &&
    !process.env.SUPABASE_DB_URL &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL
  ) {
    return;
  }

  if (!isDatabaseHealthy() || isTelemetryBreakerOpen()) {
    logger.debug("telemetry.metric_suppressed", {
      category: input.category,
      name: input.name,
      reason: !isDatabaseHealthy() ? "database_unhealthy" : "telemetry_breaker_open",
      dbRuntime: getDatabaseRuntimeStatus()
    });
    return;
  }

  try {
    await pool.query(
      `INSERT INTO "OperationalMetric" (
        id, category, name, "metricType", value, unit, tags, "requestId", "correlationId", "createdAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, NOW())`,
      [
        randomUUID(),
        input.category,
        input.name,
        input.metricType ?? "counter",
        input.value ?? 1,
        input.unit ?? null,
        JSON.stringify(input.tags ?? {}),
        input.requestId ?? (input.request ? getRequestContext(input.request).requestId : null),
        input.correlationId ?? (input.request ? getCorrelationId(input.request) : null)
      ]
    );
    closeTelemetryBreaker();
  } catch (error) {
    openTelemetryBreaker(error);

    if (!isDatabaseUnavailable(error)) {
      logger.warn("telemetry.metric_write_failed", {
        category: input.category,
        name: input.name,
        error
      });
      return;
    }

    logger.warn("telemetry.metric_write_skipped_database_unavailable", {
      category: input.category,
      name: input.name,
      breakerOpen: isTelemetryBreakerOpen(),
      failures: telemetryCircuitState.failures,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

export async function recordDurationMetric<T>(
  metric: Omit<Parameters<typeof recordMetric>[0], "value" | "metricType">,
  task: () => Promise<T>
) {
  const startedAt = Date.now();
  try {
    return await task();
  } finally {
    await recordMetric({
      ...metric,
      metricType: "histogram",
      value: Date.now() - startedAt,
      unit: "ms"
    });
  }
}

export async function captureException(error: unknown, meta: Record<string, unknown> = {}) {
  logger.error("telemetry.exception", {
    error,
    ...meta
  });

  const anyGlobal = globalThis as typeof globalThis & {
    Sentry?: {
      captureException?: (err: unknown, context?: unknown) => void;
    };
  };

  if (anyGlobal.Sentry?.captureException) {
    anyGlobal.Sentry.captureException(error, { extra: meta });
  }
}
