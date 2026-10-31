import { pool } from "@/lib/db";
import { getRuntimeEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { isDatabaseUnavailable } from "@/lib/shared-persistence";
import { recordMetric } from "@/lib/telemetry";

export type DatabaseHealthSnapshot = {
  ok: boolean;
  latencyMs: number | null;
  checkedAt: string;
  error?: string | null | undefined;
};

type DatabaseHealthCacheEntry = {
  snapshot: DatabaseHealthSnapshot;
  expiresAt: number;
};

export type TransactionClient = {
  query: typeof pool.query;
};

export const DB_STATEMENT_TIMEOUT_MS = 8_000;
export const DB_LOCK_TIMEOUT_MS = 2_000;
export const DB_IDLE_IN_TRANSACTION_TIMEOUT_MS = 5_000;
const DB_HEALTH_SUCCESS_TTL_MS = 3_000;
const DB_HEALTH_FAILURE_TTL_MS = 1_500;
let databaseHealthCache: DatabaseHealthCacheEntry | null = null;
let databaseHealthInFlight: Promise<DatabaseHealthSnapshot> | null = null;

type TransactionOptions = {
  attempts?: number | undefined;
  baseDelayMs?: number | undefined;
  rollbackOnError?: (error: unknown) => Promise<void> | void | undefined;
};

function isRetryableTransactionError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: string };
  return candidate.code === "40001" || candidate.code === "40P01";
}

function isDatabaseSaturation(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const candidate = error as Error & { code?: unknown };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  return code === "EMAXCONNSESSION" || /EMAXCONNSESSION|max clients reached|max clients are limited to pool_size/i.test(error.message);
}

function computeJitteredDelayMs(baseDelayMs: number, attempt: number) {
  const jitter = Math.floor(Math.random() * 100);
  return baseDelayMs * 2 ** (attempt - 1) + jitter;
}

export async function runWithDbRetry<T>(
  operationName: string,
  task: () => Promise<T>,
  options?: { attempts?: number; baseDelayMs?: number }
): Promise<T> {
  const attempts = options?.attempts ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 200;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const startedAt = Date.now();
    try {
      const result = await task();
      await recordMetric({
        category: "db",
        name: "query.latency",
        metricType: "histogram",
        value: Date.now() - startedAt,
        unit: "ms",
        tags: { operationName, attempt }
      });
      return result;
    } catch (error) {
      lastError = error;
      if (isDatabaseSaturation(error) || !isDatabaseUnavailable(error) || attempt === attempts) {
        logger.error("database.operation_failed", {
          operationName,
          attempt,
          attempts,
          error: error instanceof Error ? error.message : String(error)
        });
        throw error;
      }

      const delayMs = computeJitteredDelayMs(baseDelayMs, attempt);
      logger.warn("database.operation_retry", {
        operationName,
        attempt,
        attempts,
        delayMs,
        error: error instanceof Error ? error.message : String(error)
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`${operationName} failed`);
}

export async function getDatabaseHealth(): Promise<DatabaseHealthSnapshot> {
  const now = Date.now();
  if (databaseHealthCache && databaseHealthCache.expiresAt > now) {
    return databaseHealthCache.snapshot;
  }

  if (databaseHealthInFlight) {
    return databaseHealthInFlight;
  }

  const refreshPromise = (async (): Promise<DatabaseHealthSnapshot> => {
  const startedAt = Date.now();

  try {
    await runWithDbRetry("db.health", async () => {
      await pool.query("SELECT 1");
    });

    const snapshot: DatabaseHealthSnapshot = {
      ok: true,
      latencyMs: Date.now() - startedAt,
      checkedAt: new Date().toISOString(),
      error: null
    };
    databaseHealthCache = {
      snapshot,
      expiresAt: Date.now() + DB_HEALTH_SUCCESS_TTL_MS
    };
    return snapshot;
  } catch (error) {
    await recordMetric({
      category: "db",
      name: "health.failure",
      tags: {
        message: error instanceof Error ? error.message : String(error)
      }
    });
    const snapshot: DatabaseHealthSnapshot = {
      ok: false,
      latencyMs: Date.now() - startedAt,
      checkedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error)
    };
    databaseHealthCache = {
      snapshot,
      expiresAt: Date.now() + DB_HEALTH_FAILURE_TTL_MS
    };
    return snapshot;
  }
  })();

  databaseHealthInFlight = refreshPromise;
  try {
    return await refreshPromise;
  } finally {
    if (databaseHealthInFlight === refreshPromise) {
      databaseHealthInFlight = null;
    }
  }
}

export function assertDurablePersistenceAvailable(operationName: string) {
  const env = getRuntimeEnv();
  if (!env.DATABASE_URL && !env.SUPABASE_DB_URL) {
    throw new Error(`${operationName} requires durable database connectivity`);
  }
}

export async function withDbTransaction<T>(
  operationName: string,
  task: (client: TransactionClient) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  const attempts = options?.attempts ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 100;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        `SET LOCAL statement_timeout = '${DB_STATEMENT_TIMEOUT_MS}ms';
         SET LOCAL lock_timeout = '${DB_LOCK_TIMEOUT_MS}ms';
         SET LOCAL idle_in_transaction_session_timeout = '${DB_IDLE_IN_TRANSACTION_TIMEOUT_MS}ms'`
      );
      const result = await task(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      lastError = error;

      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        logger.error("database.rollback_failed", {
          operationName,
          error: rollbackError,
          originalError: error
        });
      }

      await options?.rollbackOnError?.(error);

      const retryable = !isDatabaseSaturation(error) && (isRetryableTransactionError(error) || isDatabaseUnavailable(error));
      if (!retryable || attempt === attempts) {
        logger.error("database.transaction_failed", {
          operationName,
          attempt,
          attempts,
          error
        });
        throw error;
      }

      const delayMs = computeJitteredDelayMs(baseDelayMs, attempt);
      logger.warn("database.transaction_retry", {
        operationName,
        attempt,
        attempts,
        delayMs,
        error
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } finally {
      client.release();
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`${operationName} failed`);
}

export async function tryAcquireAdvisoryLock(client: TransactionClient, key: bigint) {
  const result = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS locked", [key.toString()]);
  return result.rows[0]?.locked === true;
}
