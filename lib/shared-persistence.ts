import { pool } from "@/lib/db";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  (process.env.NODE_ENV === "production" ? undefined : process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

const globalState = globalThis as typeof globalThis & {
  __pacereachEnsuredTables?: Set<string>;
};

const ensuredTables = globalState.__pacereachEnsuredTables ?? new Set<string>();
globalState.__pacereachEnsuredTables = ensuredTables;

export function isProductionRuntime() {
  return process.env.NODE_ENV === "production";
}

export function isDatabaseUnavailable(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  const errRecord = error as unknown as Record<string, unknown>;
  const code = typeof errRecord.code === "string" ? errRecord.code : "";
  const name = typeof errRecord.name === "string" ? errRecord.name : "";
  const message = typeof error.message === "string" ? error.message : "";
  const stack = typeof error.stack === "string" ? error.stack : "";

  if (
    [
      "EPERM",
      "ECONNREFUSED",
      "ENOTFOUND",
      "EAI_AGAIN",
      "ETIMEDOUT",
      "ECONNRESET",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "EMAXCONNSESSION",
      "DB_UNAVAILABLE",
      "DB_CIRCUIT_OPEN"
    ].includes(code)
  ) {
    return true;
  }

  if (name === "AggregateError" || name === "DatabaseUnavailableError") {
    return true;
  }

  return /Runtime environment validation failed.*(DATABASE_URL|SUPABASE_DB_URL)|Database configuration is missing|DATABASE_URL or SUPABASE_DB_URL is required|DATABASE_URL is required|Can't reach database server|Connection terminated due to connection timeout|Connection terminated unexpectedly|connect ECONNREFUSED|ECONNREFUSED|connect EPERM|EPERM|AggregateError|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|EMAXCONNSESSION|max clients reached|max clients are limited to pool_size|tenant\/user|P1001|P1010|P1003|P2021|P2025|DB_CIRCUIT_OPEN|DB_UNAVAILABLE/i.test(
    `${message}\n${stack}`
  );
}

export function hasSupabaseRestAccess() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return false;
  if (
    SUPABASE_URL.includes("your-project.supabase.co") ||
    SUPABASE_URL.includes("example.com") ||
    SUPABASE_KEY.includes("REPLACE_WITH")
  ) {
    return false;
  }
  return true;
}

export function isDatabaseConfigured() {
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

export function assertProductionPersistentFallback(operation: string) {
  if (isProductionRuntime() && !hasSupabaseRestAccess()) {
    throw new Error(`${operation} requires a working database or SUPABASE_SERVICE_ROLE_KEY in production`);
  }
}

export async function ensureTable(tableKey: string, statements: string[]) {
  if (ensuredTables.has(tableKey)) {
    return;
  }

  if (!isProductionRuntime() && !isDatabaseConfigured()) {
    ensuredTables.add(tableKey);
    return;
  }

  try {
    for (const statement of statements) {
      await pool.query(statement);
    }
    ensuredTables.add(tableKey);
  } catch (err: unknown) {
    if (isDatabaseUnavailable(err)) {
      // In non-production/dev environments, don't fail hard if the database
      // is temporarily unreachable. Mark ensured so we do not spam retry logs,
      // and skip ensuring tables — callers fall back to local store.
      if (!isProductionRuntime()) {
        ensuredTables.add(tableKey);
        return;
      }
    }

    // Re-throw for production or unexpected errors
    throw err;
  }
}

function getSupabaseRestHeaders(prefer?: string) {
  if (!SUPABASE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  }

  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    ...(prefer ? { Prefer: prefer } : {})
  };
}

export async function supabaseRestRequest<T>(
  table: string,
  options: {
    method?: string;
    query?: string;
    body?: unknown;
    prefer?: string;
  } = {}
): Promise<T> {
  if (!SUPABASE_URL) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  }

  const requestUrl = new URL(`/rest/v1/${table}`, SUPABASE_URL);
  if (options.query) {
    requestUrl.search = options.query;
  }

  const headers = getSupabaseRestHeaders(options.prefer);
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers
  };
  if (options.body) {
    init.body = JSON.stringify(options.body);
  }

  const response = await fetch(requestUrl, init);

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase REST ${options.method ?? "GET"} ${table} failed: ${response.status} ${responseText}`);
  }

  if (!responseText) {
    return null as T;
  }

  return JSON.parse(responseText) as T;
}
