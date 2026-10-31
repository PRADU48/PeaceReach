/**
 * INTERNAL-ONLY: Section 4 — Queue Worker Lease (Render Free Optimized)
 *
 * Replaces the buggy Postgres advisory lock system which leaked across
 * connection pools. We now use an atomic UPSERT that checks the `expiresAt`
 * timestamp. This ensures zero "zombie locks" if a serverless function is
 * killed, and requires zero connection state to maintain.
 */

import { randomUUID } from "crypto";
import { pool } from "@/lib/db";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";

const inMemoryLeases = new Map<string, { holderId: string; expiresAt: number }>();

/**
 * Acquire a worker lease. Returns immediately (non-blocking).
 * If already held and not expired, returns acquired=false.
 */
export async function acquireQueueWorkerLease(input: {
  workerKey: string;
  holderId?: string;
  ttlMs?: number;
  metadata?: Record<string, unknown>;
}) {
  const holderId = input.holderId ?? randomUUID();
  const ttlMs = input.ttlMs ?? 60_000;
  const now = Date.now();

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const existing = inMemoryLeases.get(input.workerKey);
    if (existing && existing.expiresAt > now && existing.holderId !== holderId) {
      return { acquired: false, holderId };
    }
    inMemoryLeases.set(input.workerKey, { holderId, expiresAt: now + ttlMs });
    return { acquired: true, holderId };
  }

  try {
    const expiresAt = new Date(now + ttlMs).toISOString();

    // Atomic UPSERT lock acquisition
    const result = await pool.query(
      `INSERT INTO "QueueWorkerLease" (
         "workerKey", "holderId", "heartbeatAt", "expiresAt", metadata, "createdAt", "updatedAt"
       ) VALUES ($1, $2, NOW(), $3, $4::jsonb, NOW(), NOW())
       ON CONFLICT ("workerKey") DO UPDATE 
       SET 
         "holderId"   = EXCLUDED."holderId",
         "heartbeatAt" = NOW(),
         "expiresAt"  = EXCLUDED."expiresAt",
         metadata     = EXCLUDED.metadata,
         "updatedAt"  = NOW()
       WHERE "QueueWorkerLease"."expiresAt" < NOW() 
          OR "QueueWorkerLease"."holderId" = EXCLUDED."holderId"
       RETURNING "holderId"`,
      [input.workerKey, holderId, expiresAt, JSON.stringify(input.metadata ?? {})]
    );

    const acquired = (result.rowCount ?? 0) > 0;
    return { acquired, holderId };
  } catch (err) {
    if (isDatabaseUnavailable(err)) {
      const existing = inMemoryLeases.get(input.workerKey);
      if (existing && existing.expiresAt > now && existing.holderId !== holderId) {
        return { acquired: false, holderId };
      }
      inMemoryLeases.set(input.workerKey, { holderId, expiresAt: now + ttlMs });
      return { acquired: true, holderId };
    }
    throw err;
  }
}

/**
 * Heartbeat — extends the lease TTL and refreshes heartbeatAt.
 */
export async function heartbeatQueueWorkerLease(
  workerKey: string,
  holderId: string,
  ttlMs = 60_000
) {
  const now = Date.now();
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const existing = inMemoryLeases.get(workerKey);
    if (existing && existing.holderId === holderId) {
      existing.expiresAt = now + ttlMs;
      return true;
    }
    return false;
  }

  try {
    const result = await pool.query(
      `UPDATE "QueueWorkerLease"
         SET "heartbeatAt" = NOW(),
             "expiresAt"   = $3,
             "updatedAt"   = NOW()
         WHERE "workerKey" = $1
           AND "holderId"  = $2`,
      [workerKey, holderId, new Date(now + ttlMs).toISOString()]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    if (isDatabaseUnavailable(err)) {
      const existing = inMemoryLeases.get(workerKey);
      if (existing && existing.holderId === holderId) {
        existing.expiresAt = now + ttlMs;
        return true;
      }
      return false;
    }
    throw err;
  }
}

/**
 * Release — explicitly delete the lease row.
 */
export async function releaseQueueWorkerLease(
  workerKey: string,
  holderId: string
) {
  inMemoryLeases.delete(workerKey);

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return;
  }

  try {
    await pool.query(
      `DELETE FROM "QueueWorkerLease" WHERE "workerKey" = $1 AND "holderId" = $2`,
      [workerKey, holderId]
    );
  } catch (err) {
    if (isDatabaseUnavailable(err)) {
      return;
    }
    throw err;
  }
}
