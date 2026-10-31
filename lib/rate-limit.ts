import { pool } from "@/lib/db";
import { ensureTable, hasSupabaseRestAccess, isDatabaseUnavailable, supabaseRestRequest } from "@/lib/shared-persistence";

type RateLimitOptions = {
  key: string;
  limit: number;
  windowMs: number;
};

type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
};

type Bucket = {
  count: number;
  resetAt: number;
};

const RATE_LIMIT_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS "RateLimitBucket" (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    "resetAt" TIMESTAMPTZ NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "RateLimitBucket_resetAt_idx"
    ON "RateLimitBucket" ("resetAt")`
];

const globalState = globalThis as typeof globalThis & {
  __pacereachRateLimitBuckets?: Map<string, Bucket>;
};

const buckets = globalState.__pacereachRateLimitBuckets ?? new Map<string, Bucket>();
globalState.__pacereachRateLimitBuckets = buckets;

async function ensureRateLimitTable() {
  await ensureTable("RateLimitBucket", RATE_LIMIT_TABLE_SQL);
}

function checkMemoryRateLimit(options: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(options.key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(options.key, {
      count: 1,
      resetAt: now + options.windowMs
    });

    return {
      allowed: true,
      remaining: Math.max(0, options.limit - 1),
      retryAfterMs: 0
    };
  }

  if (bucket.count >= options.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, bucket.resetAt - now)
    };
  }

  bucket.count += 1;
  buckets.set(options.key, bucket);

  return {
    allowed: true,
    remaining: Math.max(0, options.limit - bucket.count),
    retryAfterMs: 0
  };
}

export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }

  return request.headers.get("x-real-ip") || "unknown";
}

async function checkDatabaseRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  await ensureRateLimitTable();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query('DELETE FROM "RateLimitBucket" WHERE "resetAt" <= $1', [new Date().toISOString()]);

    const result = await client.query<{ count: number; resetAt: string }>(
      'SELECT count, "resetAt" FROM "RateLimitBucket" WHERE key = $1 LIMIT 1 FOR UPDATE',
      [options.key]
    );

    const row = result.rows[0];
    const now = Date.now();

    if (!row) {
      const resetAt = new Date(now + options.windowMs);
      await client.query(
        'INSERT INTO "RateLimitBucket" (key, count, "resetAt", "updatedAt") VALUES ($1, $2, $3, $4)',
        [options.key, 1, resetAt.toISOString(), new Date().toISOString()]
      );
      await client.query("COMMIT");
      return {
        allowed: true,
        remaining: Math.max(0, options.limit - 1),
        retryAfterMs: 0
      };
    }

    const resetAtMs = new Date(row.resetAt).getTime();
    if (Number.isNaN(resetAtMs) || resetAtMs <= now) {
      const nextResetAt = new Date(now + options.windowMs);
      await client.query(
        'UPDATE "RateLimitBucket" SET count = $1, "resetAt" = $2, "updatedAt" = $3 WHERE key = $4',
        [1, nextResetAt.toISOString(), new Date().toISOString(), options.key]
      );
      await client.query("COMMIT");
      return {
        allowed: true,
        remaining: Math.max(0, options.limit - 1),
        retryAfterMs: 0
      };
    }

    if (row.count >= options.limit) {
      await client.query("COMMIT");
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, resetAtMs - now)
      };
    }

    const nextCount = row.count + 1;
    await client.query(
      'UPDATE "RateLimitBucket" SET count = $1, "updatedAt" = $2 WHERE key = $3',
      [nextCount, new Date().toISOString(), options.key]
    );
    await client.query("COMMIT");

    return {
      allowed: true,
      remaining: Math.max(0, options.limit - nextCount),
      retryAfterMs: 0
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function checkSupabaseRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  const now = Date.now();
  const rows = await supabaseRestRequest<Array<{ key: string; count: number; resetAt: string }>>("RateLimitBucket", {
    query: new URLSearchParams({
      select: "key,count,resetAt",
      key: `eq.${options.key}`,
      limit: "1"
    }).toString()
  });
  const row = rows[0];

  if (!row) {
    const resetAt = new Date(now + options.windowMs).toISOString();
    await supabaseRestRequest("RateLimitBucket", {
      method: "POST",
      body: {
        key: options.key,
        count: 1,
        resetAt,
        updatedAt: new Date().toISOString()
      }
    });
    return {
      allowed: true,
      remaining: Math.max(0, options.limit - 1),
      retryAfterMs: 0
    };
  }

  const resetAtMs = new Date(row.resetAt).getTime();
  if (Number.isNaN(resetAtMs) || resetAtMs <= now) {
    const nextResetAt = new Date(now + options.windowMs).toISOString();
    await supabaseRestRequest("RateLimitBucket", {
      method: "PATCH",
      query: new URLSearchParams({ key: `eq.${options.key}` }).toString(),
      body: {
        count: 1,
        resetAt: nextResetAt,
        updatedAt: new Date().toISOString()
      }
    });
    return {
      allowed: true,
      remaining: Math.max(0, options.limit - 1),
      retryAfterMs: 0
    };
  }

  if (row.count >= options.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, resetAtMs - now)
    };
  }

  const nextCount = row.count + 1;
  await supabaseRestRequest("RateLimitBucket", {
    method: "PATCH",
    query: new URLSearchParams({ key: `eq.${options.key}` }).toString(),
    body: {
      count: nextCount,
      updatedAt: new Date().toISOString()
    }
  });

  return {
    allowed: true,
    remaining: Math.max(0, options.limit - nextCount),
    retryAfterMs: 0
  };
}

export async function checkRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  if (process.env.NODE_ENV !== "production") {
    return checkMemoryRateLimit(options);
  }

  try {
    return await checkDatabaseRateLimit(options);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    return checkSupabaseRateLimit(options);
  }

  throw new Error("Durable rate limiting is unavailable");
}

export async function checkRateLimits(options: RateLimitOptions[]): Promise<RateLimitResult> {
  let lowestRemaining = Number.POSITIVE_INFINITY;
  let highestRetryAfterMs = 0;

  for (const option of options) {
    const result = await checkRateLimit(option);
    lowestRemaining = Math.min(lowestRemaining, result.remaining);
    highestRetryAfterMs = Math.max(highestRetryAfterMs, result.retryAfterMs);

    if (!result.allowed) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: result.retryAfterMs
      };
    }
  }

  return {
    allowed: true,
    remaining: Number.isFinite(lowestRemaining) ? lowestRemaining : 0,
    retryAfterMs: highestRetryAfterMs
  };
}
