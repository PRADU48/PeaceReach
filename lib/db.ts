import { Pool } from "pg";
import { parse as parseConnectionString } from "pg-connection-string";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  pgTable,
  text,
  integer,
  timestamp,
  boolean
} from "drizzle-orm/pg-core";
import { getDatabaseConnectionString } from "@/lib/env";
import { logger } from "@/lib/logger";
import { recordPerfEvent } from "@/lib/perf-observability";

const globalDb = globalThis as unknown as {
  poolInstance?: Pool;
  drizzleInstance?: ReturnType<typeof drizzle>;
  startupProbeStarted?: boolean;
};

let shutdownHandlersRegistered = false;
let poolClosed = false;
let shutdownInFlight: Promise<void> | null = null;
let poolInstance: Pool | null = globalDb.poolInstance ?? null;
let drizzleInstance: ReturnType<typeof drizzle> | null = globalDb.drizzleInstance ?? null;
let poolConnectHookRegistered = false;
let startupProbeStarted = Boolean(globalDb.startupProbeStarted);

const databaseEndpoint: {
  host: string;
  port: string;
  isSupabasePooler: boolean;
} = {
  host: "unknown",
  port: "unknown",
  isSupabasePooler: false
};

function normalizeSslModeCompatibility(connectionString: string) {
  try {
    const parsed = new URL(connectionString);
    const sslmode = (parsed.searchParams.get("sslmode") ?? "").trim().toLowerCase();
    const useLibpqCompat = (parsed.searchParams.get("uselibpqcompat") ?? "").trim().toLowerCase();

    if (
      (sslmode === "prefer" || sslmode === "require" || sslmode === "verify-ca") &&
      useLibpqCompat !== "true"
    ) {
      parsed.searchParams.set("sslmode", "verify-full");
      return parsed.toString();
    }
  } catch {
    // Keep the original value if URL parsing fails.
  }

  return connectionString;
}

type DatabaseErrorClassification =
  | "timeout"
  | "dns"
  | "connection_refused"
  | "network_unreachable"
  | "socket_terminated"
  | "connection_saturation"
  | "auth"
  | "sql"
  | "unknown";

type DatabaseRuntimeStatus = {
  healthy: boolean;
  unavailable: boolean;
  circuitOpen: boolean;
  circuitOpenUntil: string | null;
  consecutiveFailures: number;
  lastErrorAt: string | null;
  lastErrorClass: DatabaseErrorClassification | null;
  lastErrorMessage: string | null;
  lastSuccessAt: string | null;
};

const RETRYABLE_DB_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "57P01",
  "57P02",
  "57P03"
]);

const NON_RETRYABLE_DB_CODES = new Set(["28P01", "3D000", "EMAXCONNSESSION"]);

const DB_RETRY_ATTEMPTS = Number(process.env.DB_RETRY_ATTEMPTS ?? 3);
const DB_RETRY_BASE_DELAY_MS = Number(process.env.DB_RETRY_BASE_DELAY_MS ?? 250);
const DB_RETRY_MAX_DELAY_MS = Number(process.env.DB_RETRY_MAX_DELAY_MS ?? 2_000);
const DB_CIRCUIT_FAILURE_THRESHOLD = Number(process.env.DB_CIRCUIT_FAILURE_THRESHOLD ?? 5);
const DB_CIRCUIT_OPEN_MS = Number(process.env.DB_CIRCUIT_OPEN_MS ?? 15_000);
const DB_STARTUP_PROBE_ATTEMPTS = Number(process.env.DB_STARTUP_PROBE_ATTEMPTS ?? 4);
const DB_STARTUP_PROBE_BASE_DELAY_MS = Number(process.env.DB_STARTUP_PROBE_BASE_DELAY_MS ?? 400);
const PRODUCTION_SERVERLESS_POOL_MAX = 2;

const databaseRuntimeState: {
  unavailable: boolean;
  consecutiveFailures: number;
  lastErrorAt: number | null;
  lastErrorClass: DatabaseErrorClassification | null;
  lastErrorMessage: string | null;
  lastSuccessAt: number | null;
  circuitOpenUntil: number | null;
} = {
  unavailable: false,
  consecutiveFailures: 0,
  lastErrorAt: null,
  lastErrorClass: null,
  lastErrorMessage: null,
  lastSuccessAt: null,
  circuitOpenUntil: null
};

function getErrorCode(error: unknown) {
  if (!error || typeof error !== "object") {
    return "";
  }

  const candidate = error as { code?: unknown };
  return typeof candidate.code === "string" ? candidate.code : "";
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export function isDatabaseConnectionSaturationError(error: unknown) {
  const code = getErrorCode(error);
  const message = getErrorMessage(error);

  return code === "EMAXCONNSESSION" || /EMAXCONNSESSION|max clients reached|max clients are limited to pool_size/i.test(message);
}

export function classifyDatabaseError(error: unknown): DatabaseErrorClassification {
  const code = getErrorCode(error);
  const message = getErrorMessage(error);

  if (isDatabaseConnectionSaturationError(error)) {
    return "connection_saturation";
  }

  if (code === "ETIMEDOUT" || /timeout|Connection terminated due to connection timeout|statement timeout/i.test(message)) {
    return "timeout";
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || /lookup|dns|ENOTFOUND|EAI_AGAIN/i.test(message)) {
    return "dns";
  }

  if (code === "ECONNREFUSED" || /ECONNREFUSED|connection refused/i.test(message)) {
    return "connection_refused";
  }

  if (code === "ENETUNREACH" || code === "EHOSTUNREACH" || /network is unreachable|no route to host/i.test(message)) {
    return "network_unreachable";
  }

  if (code === "ECONNRESET" || /Connection terminated unexpectedly|terminated unexpectedly|ECONNRESET/i.test(message)) {
    return "socket_terminated";
  }

  if (code === "28P01" || /password authentication failed|authentication failed/i.test(message)) {
    return "auth";
  }

  if (/^\d[A-Z0-9]{4}$/.test(code)) {
    return "sql";
  }

  return "unknown";
}

function isRetryableDatabaseError(error: unknown) {
  if (isDatabaseConnectionSaturationError(error)) {
    return false;
  }

  const code = getErrorCode(error);
  if (NON_RETRYABLE_DB_CODES.has(code)) {
    return false;
  }

  if (RETRYABLE_DB_CODES.has(code)) {
    return true;
  }

  const classification = classifyDatabaseError(error);
  return (
    classification === "timeout" ||
    classification === "dns" ||
    classification === "connection_refused" ||
    classification === "network_unreachable" ||
    classification === "socket_terminated"
  );
}

export function resolveDatabasePoolMax(input: {
  nodeEnv?: string | undefined;
  dbPoolMax?: string | undefined;
}) {
  const defaultMax = input.nodeEnv === "production" ? PRODUCTION_SERVERLESS_POOL_MAX : 10;
  const requestedMax = Number(input.dbPoolMax ?? defaultMax);
  if (!Number.isFinite(requestedMax) || requestedMax < 1) {
    return defaultMax;
  }

  return input.nodeEnv === "production"
    ? Math.min(PRODUCTION_SERVERLESS_POOL_MAX, requestedMax)
    : requestedMax;
}

function computeBackoffDelayMs(attempt: number, baseDelayMs: number, maxDelayMs: number) {
  const jitter = Math.floor(Math.random() * 120);
  return Math.min(baseDelayMs * 2 ** (attempt - 1) + jitter, maxDelayMs);
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function markDatabaseSuccess() {
  databaseRuntimeState.unavailable = false;
  databaseRuntimeState.consecutiveFailures = 0;
  databaseRuntimeState.lastSuccessAt = Date.now();
  databaseRuntimeState.circuitOpenUntil = null;
}

function markDatabaseFailure(error: unknown) {
  databaseRuntimeState.unavailable = true;
  databaseRuntimeState.consecutiveFailures += 1;
  databaseRuntimeState.lastErrorAt = Date.now();
  databaseRuntimeState.lastErrorClass = classifyDatabaseError(error);
  databaseRuntimeState.lastErrorMessage = getErrorMessage(error);

  if (
    databaseRuntimeState.consecutiveFailures >= DB_CIRCUIT_FAILURE_THRESHOLD &&
    isRetryableDatabaseError(error)
  ) {
    databaseRuntimeState.circuitOpenUntil = Date.now() + DB_CIRCUIT_OPEN_MS;
  }
}

function getDatabaseLogContext() {
  return {
    host: databaseEndpoint.host,
    port: databaseEndpoint.port,
    isSupabasePooler: databaseEndpoint.isSupabasePooler,
    poolMax: resolveDatabasePoolMax({
      nodeEnv: process.env.NODE_ENV,
      dbPoolMax: process.env.DB_POOL_MAX
    }),
    retryPolicy: {
      attempts: DB_RETRY_ATTEMPTS,
      baseDelayMs: DB_RETRY_BASE_DELAY_MS,
      maxDelayMs: DB_RETRY_MAX_DELAY_MS
    }
  };
}

function isCircuitOpen() {
  const openUntil = databaseRuntimeState.circuitOpenUntil;
  return typeof openUntil === "number" && openUntil > Date.now();
}

function isDbConfiguredLocally() {
  const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || "";
  if (!dbUrl) return false;
  if (
    dbUrl.includes("aws-0-region.pooler.supabase.com") ||
    dbUrl.includes("host:6543") ||
    dbUrl.includes("your-project") ||
    dbUrl.includes("user:password")
  ) {
    return false;
  }
  return true;
}

function assertCircuitClosed(operationName: string) {
  if (process.env.NODE_ENV === "development" && !isDbConfiguredLocally()) {
    throw new DatabaseUnavailableError(
      `${operationName} short-circuited while database is unconfigured in development`,
      {
        code: "DB_UNAVAILABLE",
        classification: "network_unreachable",
        retryable: false
      }
    );
  }

  if (!isCircuitOpen()) {
    return;
  }

  throw new DatabaseUnavailableError(
    `${operationName} short-circuited while database circuit breaker is open`,
    {
      code: "DB_CIRCUIT_OPEN",
      classification: "network_unreachable",
      retryable: true,
      cause: databaseRuntimeState.lastErrorMessage ?? undefined
    }
  );
}

export class DatabaseUnavailableError extends Error {
  code: string;
  classification: DatabaseErrorClassification;
  retryable: boolean;

  constructor(
    message: string,
    options?: {
      code?: string;
      classification?: DatabaseErrorClassification;
      retryable?: boolean;
      cause?: unknown;
    }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "DatabaseUnavailableError";
    this.code = options?.code ?? "DB_UNAVAILABLE";
    this.classification = options?.classification ?? "unknown";
    this.retryable = options?.retryable ?? true;
  }
}

export function toDatabaseUnavailableError(error: unknown, operationName = "database.operation") {
  if (error instanceof DatabaseUnavailableError) {
    return error;
  }

  const classification = classifyDatabaseError(error);
  const retryable = isRetryableDatabaseError(error);
  const code = getErrorCode(error) || "DB_UNAVAILABLE";
  const message = `${operationName} failed: ${getErrorMessage(error)}`;
  return new DatabaseUnavailableError(message, {
    code,
    classification,
    retryable,
    cause: error
  });
}

export function isDatabaseUnavailableError(error: unknown) {
  if (error instanceof DatabaseUnavailableError) {
    return true;
  }

  const classification = classifyDatabaseError(error);
  return (
    classification === "timeout" ||
    classification === "dns" ||
    classification === "connection_refused" ||
    classification === "network_unreachable" ||
    classification === "socket_terminated" ||
    classification === "connection_saturation"
  );
}

export function getDatabaseRuntimeStatus(): DatabaseRuntimeStatus {
  return {
    healthy: !databaseRuntimeState.unavailable && !isCircuitOpen(),
    unavailable: databaseRuntimeState.unavailable,
    circuitOpen: isCircuitOpen(),
    circuitOpenUntil:
      typeof databaseRuntimeState.circuitOpenUntil === "number"
        ? new Date(databaseRuntimeState.circuitOpenUntil).toISOString()
        : null,
    consecutiveFailures: databaseRuntimeState.consecutiveFailures,
    lastErrorAt:
      typeof databaseRuntimeState.lastErrorAt === "number"
        ? new Date(databaseRuntimeState.lastErrorAt).toISOString()
        : null,
    lastErrorClass: databaseRuntimeState.lastErrorClass,
    lastErrorMessage: databaseRuntimeState.lastErrorMessage,
    lastSuccessAt:
      typeof databaseRuntimeState.lastSuccessAt === "number"
        ? new Date(databaseRuntimeState.lastSuccessAt).toISOString()
        : null
  };
}

export function isDatabaseHealthy() {
  return getDatabaseRuntimeStatus().healthy;
}

async function executeWithRetry<T>(operationName: string, task: () => Promise<T>) {
  assertCircuitClosed(operationName);

  const startedAt = Date.now();
  let lastError: unknown;
  for (let attempt = 1; attempt <= DB_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const result = await task();
      markDatabaseSuccess();
      recordPerfEvent({
        kind: "db",
        at: new Date().toISOString(),
        operation: operationName,
        attempts: attempt,
        success: true,
        durationMs: Date.now() - startedAt,
        ...getDatabaseLogContext()
      });
      return result;
    } catch (error) {
      lastError = error;
      markDatabaseFailure(error);

      const retryable = isRetryableDatabaseError(error);
      if (!retryable || attempt === DB_RETRY_ATTEMPTS) {
        const wrapped = toDatabaseUnavailableError(error, operationName);
        recordPerfEvent({
          kind: "db",
          at: new Date().toISOString(),
          operation: operationName,
          attempts: attempt,
          success: false,
          durationMs: Date.now() - startedAt,
          ...getDatabaseLogContext()
        });
        logger.error("database.operation_failed", {
          operationName,
          attempt,
          attempts: DB_RETRY_ATTEMPTS,
          durationMs: Date.now() - startedAt,
          ...getDatabaseLogContext(),
          classification: wrapped.classification,
          code: wrapped.code,
          message: wrapped.message,
          runtime: getDatabaseRuntimeStatus()
        });
        throw wrapped;
      }

      const delayMs = computeBackoffDelayMs(attempt, DB_RETRY_BASE_DELAY_MS, DB_RETRY_MAX_DELAY_MS);
      logger.warn("database.operation_retry", {
        operationName,
        attempt,
        attempts: DB_RETRY_ATTEMPTS,
        delayMs,
        ...getDatabaseLogContext(),
        classification: classifyDatabaseError(error),
        code: getErrorCode(error),
        message: getErrorMessage(error)
      });
      await sleep(delayMs);
    }
  }

  throw toDatabaseUnavailableError(lastError, operationName);
}

async function runStartupProbe(pool: Pool, connectionString: string) {
  if (startupProbeStarted) {
    return;
  }
  startupProbeStarted = true;
  globalDb.startupProbeStarted = true;

  let parsedHost = "unknown";
  let parsedPort = "unknown";
  try {
    const parsed = new URL(connectionString);
    parsedHost = parsed.hostname;
    parsedPort = parsed.port || "5432";
  } catch {
    // Best effort only.
  }

  logger.info("database.startup_probe_begin", {
    host: parsedHost,
    port: parsedPort,
    attempts: DB_STARTUP_PROBE_ATTEMPTS,
    nodeEnv: process.env.NODE_ENV ?? "unknown"
  });

  for (let attempt = 1; attempt <= DB_STARTUP_PROBE_ATTEMPTS; attempt += 1) {
    const startedAt = Date.now();
    try {
      await pool.query("SELECT 1");
      markDatabaseSuccess();
      logger.info("database.startup_probe_ok", {
        attempt,
        latencyMs: Date.now() - startedAt,
        runtime: getDatabaseRuntimeStatus()
      });
      return;
    } catch (error) {
      markDatabaseFailure(error);
      const classification = classifyDatabaseError(error);
      const retryable = isRetryableDatabaseError(error);
      logger.warn("database.probe_failed", {
        attempt,
        attempts: DB_STARTUP_PROBE_ATTEMPTS,
        latencyMs: Date.now() - startedAt,
        classification,
        retryable,
        code: getErrorCode(error),
        message: getErrorMessage(error),
        runtime: getDatabaseRuntimeStatus(),
        diagnosticsHint:
          "Verify DNS + TCP to DB host (dig, nc, openssl, psql) and test IPv4 vs IPv6 routes."
      });

      if (!retryable || attempt === DB_STARTUP_PROBE_ATTEMPTS) {
        break;
      }

      const delayMs = computeBackoffDelayMs(
        attempt,
        DB_STARTUP_PROBE_BASE_DELAY_MS,
        DB_RETRY_MAX_DELAY_MS
      );
      await sleep(delayMs);
    }
  }

  logger.error("database.startup_probe_exhausted", {
    host: parsedHost,
    port: parsedPort,
    runtime: getDatabaseRuntimeStatus()
  });
}

function getPool() {
  if (poolInstance) {
    return poolInstance;
  }

  const originalConnectionString = getDatabaseConnectionString();
  const connectionString = normalizeSslModeCompatibility(originalConnectionString);
  const isSupabasePooler = connectionString.includes("pooler.supabase.com");
  const isSupabase = connectionString.includes("supabase.co") || connectionString.includes("supabase.com");
  
  // The runtime environment (e.g., Render) must be fully authoritative over DATABASE_URL.
  // Connections must use the URL exactly as provided. No mutations or automatic overrides are permitted.
  // When using Supabase transaction poolers (aws-1-us-east-1.pooler.supabase.com:6543), the proxy handles
  // IPv4 natively.

  const parsedConfig = parseConnectionString(connectionString);
  databaseEndpoint.host =
    typeof parsedConfig.host === "string" && parsedConfig.host.length > 0
      ? parsedConfig.host
      : "unknown";
  databaseEndpoint.port =
    typeof parsedConfig.port === "string" && parsedConfig.port.length > 0
      ? parsedConfig.port
      : "5432";
  databaseEndpoint.isSupabasePooler = isSupabasePooler;

  const sslConfig = isSupabasePooler
    ? {
        ssl: {
          rejectUnauthorized: process.env.DB_SSL_ALLOW_SELF_SIGNED === "true" ? false : true,
          ...(process.env.DB_SSL_CA_CERT ? { ca: process.env.DB_SSL_CA_CERT } : {})
        }
      }
    : isSupabase
      ? {
          ssl: {
            rejectUnauthorized: true,
            ...(process.env.DB_SSL_CA_CERT ? { ca: process.env.DB_SSL_CA_CERT } : {})
          }
        }
      : process.env.DB_SSL === "true"
        ? { ssl: { rejectUnauthorized: true, ...(process.env.DB_SSL_CA_CERT ? { ca: process.env.DB_SSL_CA_CERT } : {}) } }
        : {};

  const poolMax = resolveDatabasePoolMax({
    nodeEnv: process.env.NODE_ENV,
    dbPoolMax: process.env.DB_POOL_MAX
  });

  poolInstance = new Pool({
    ...parsedConfig,
    max: poolMax,
    idleTimeoutMillis: Number(process.env.DB_POOL_IDLE_TIMEOUT_MS ?? 30_000),
    connectionTimeoutMillis: Number(process.env.DB_POOL_CONNECT_TIMEOUT_MS ?? 5_000),
    keepAlive: true,
    keepAliveInitialDelayMillis: Number(process.env.DB_POOL_KEEPALIVE_INITIAL_DELAY_MS ?? 10_000),
    query_timeout: 8_000,
    statement_timeout: 8000,
    allowExitOnIdle: process.env.NODE_ENV !== "production",
    ...sslConfig
  } as any);
  globalDb.poolInstance = poolInstance;
  registerPoolConnectHook(poolInstance);
  poolInstance.on("error", (err) => {
    markDatabaseFailure(err);
    const classification = classifyDatabaseError(err);
    const logData = {
      code: getErrorCode(err),
      classification,
      message: getErrorMessage(err),
      runtime: getDatabaseRuntimeStatus()
    };
    if (classification === "socket_terminated" || classification === "timeout") {
      logger.info("database.pool_error", logData);
    } else {
      logger.warn("database.pool_error", logData);
    }
  });
  registerShutdownHandlers();
  return poolInstance;
}

export async function runDatabaseStartupProbeForReadiness() {
  const originalConnectionString = getDatabaseConnectionString();
  const connectionString = normalizeSslModeCompatibility(originalConnectionString);
  await runStartupProbe(getPool(), connectionString);
}

function registerPoolConnectHook(pool: Pool) {
  if (poolConnectHookRegistered) {
    return;
  }

  poolConnectHookRegistered = true;
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      logger.warn("database.client_socket_error", {
        code: getErrorCode(err),
        message: getErrorMessage(err)
      });
    });
  });
}

function registerShutdownHandlers() {
  if (shutdownHandlersRegistered) {
    return;
  }

  shutdownHandlersRegistered = true;
  const shutdown = async (signal: string) => {
    if (poolClosed) {
      return;
    }
    if (!poolInstance) {
      poolClosed = true;
      return;
    }
    if (shutdownInFlight) {
      return shutdownInFlight;
    }

    logger.info("database.shutdown_start", { signal });
    shutdownInFlight = (async () => {
      try {
        await poolInstance?.end();
        poolClosed = true;
        logger.info("database.shutdown_complete", { signal });
      } catch (error) {
        logger.error("database.shutdown_failed", { signal, error });
      } finally {
        shutdownInFlight = null;
        poolInstance = null;
      }
    })();

    return shutdownInFlight;
  };

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

export const pool = new Proxy({} as Pool, {
  get(_target, prop, receiver) {
    if (prop === "end") {
      return async () => {
        if (!poolInstance) {
          poolClosed = true;
          return;
        }

        await poolInstance.end();
        poolClosed = true;
        poolInstance = null;
      };
    }

    const target = getPool();
    if (prop === "query") {
      return async (...args: Parameters<Pool["query"]>) =>
        executeWithRetry("pool.query", async () => target.query(...args));
    }

    if (prop === "connect") {
      return async (...args: Parameters<Pool["connect"]>) =>
        executeWithRetry("pool.connect", async () => target.connect(...args));
    }

    const value = Reflect.get(target, prop, receiver);

    return typeof value === "function" ? value.bind(target) : value;
  }
});

function getDb() {
  if (drizzleInstance) {
    return drizzleInstance;
  }

  drizzleInstance = drizzle(getPool());
  globalDb.drizzleInstance = drizzleInstance;
  return drizzleInstance;
}

export const db = new Proxy({} as ReturnType<typeof drizzle>, {
  get(_target, prop, receiver) {
    const target = getDb();
    const value = Reflect.get(target, prop, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  }
});

// Minimal table definitions matching the current DB schema (subset used by app)
export const User = pgTable("\"User\"", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  passwordHash: text("passwordHash"),
  currentPlanId: text("currentPlanId"),
  subscriptionStatus: text("subscriptionStatus"),
  subscriptionExpiresAt: timestamp("subscriptionExpiresAt"),
  createdAt: timestamp("createdAt")
});

export const SmtpAccount = pgTable("\"SmtpAccount\"", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull(),
  username: text("username"),
  encryptedPassword: text("encryptedPassword"),
  fromEmail: text("fromEmail"),
  secure: boolean("secure").notNull(),
  createdAt: timestamp("createdAt"),
  updatedAt: timestamp("updatedAt")
});

export const Campaign = pgTable("\"Campaign\"", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull(),
  scheduledAt: timestamp("scheduledAt"),
  createdAt: timestamp("createdAt"),
  updatedAt: timestamp("updatedAt")
});

export const Recipient = pgTable("\"Recipient\"", {
  id: text("id").primaryKey(),
  campaignId: text("campaignId").notNull(),
  email: text("email").notNull(),
  name: text("name"),
  company: text("company"),
  status: text("status").notNull(),
  createdAt: timestamp("createdAt")
});

export const UsageEvent = pgTable("\"UsageEvent\"", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull(),
  campaignId: text("campaignId"),
  recipientId: text("recipientId"),
  step: integer("step"),
  eventType: text("eventType").notNull(),
  createdAt: timestamp("createdAt").notNull()
});

export const Template = pgTable("\"Template\"", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull(),
  name: text("name").notNull(),
  subject: text("subject"),
  body: text("body"),
  createdAt: timestamp("createdAt")
});

export const SystemEvent = pgTable("\"SystemEvent\"", {
  id: text("id").primaryKey(),
  eventType: text("eventType").notNull(),
  userId: text("userId"),
  metadata: text("metadata"), // Store as stringified JSON if needed, or use custom jsonb if available
  createdAt: timestamp("createdAt").notNull()
});

// Export for other modules to use
export default db;
