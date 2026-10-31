/**
 * Part 3 — Session-scoped advisory lock implementation.
 *
 * Problem: pool.query() may use different connections for lock/unlock,
 *          making the advisory lock ineffective.
 *
 * Solution: Use pool.connect() to get a dedicated client. Lock and unlock
 *           on the SAME client. If the process crashes, the connection dies,
 *           and Postgres auto-releases the lock.
 *
 * Usage:
 *   const lock = await acquireAdvisoryLock("webhook_process");
 *   if (!lock.acquired) return; // another worker holds it
 *   try { ... } finally { await lock.release(); }
 */

import { pool } from "@/lib/db";
import type { PoolClient } from "pg";
import { safeCaptureMessage } from "@/lib/sentry-safe";

export interface AdvisoryLockHandle {
  acquired: boolean;
  release: () => Promise<void>;
}

// Deterministic int64 key from a string name via simple hash
function computeLockKey(name: string): number {
  let hash = 5381;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 33) ^ name.charCodeAt(i);
  }
  // Keep in int32 range for pg_try_advisory_lock
  return Math.abs(hash) % 2147483647;
}

// In-process lock registry: prevents the same process from leaking clients
const activeLocks = new Map<number, PoolClient>();

/**
 * Acquire a session-scoped advisory lock.
 *
 * Returns a handle with `.acquired` and `.release()`.
 * The lock is held on the returned client's connection.
 * On process crash, Postgres auto-releases.
 */
export async function acquireAdvisoryLock(
  name: string,
  _options?: { timeoutMs?: number }
): Promise<AdvisoryLockHandle> {
  const key = computeLockKey(name);

  // If this process already holds the lock, return immediately
  if (activeLocks.has(key)) {
    return {
      acquired: true,
      release: async () => {
        /* already held by this call — parent release will clean up */
      },
    };
  }

  const client = await pool.connect();

  try {
    const res = await client.query(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [key]
    );

    const locked = res.rows[0]?.locked === true;

    if (!locked) {
      client.release();
      return {
        acquired: false,
        release: async () => {},
      };
    }

    activeLocks.set(key, client);

    return {
      acquired: true,
      release: async () => {
        try {
          await client.query("SELECT pg_advisory_unlock($1)", [key]);
        } catch (err) {
          safeCaptureMessage("Advisory lock unlock failed", {
            level: "warning",
            extra: { name, key, error: String(err) },
          });
        } finally {
          activeLocks.delete(key);
          client.release();
        }
      },
    };
  } catch (err) {
    client.release();
    throw err;
  }
}

/**
 * Release all advisory locks held by this process.
 * Called on graceful shutdown.
 */
export async function releaseAllAdvisoryLocks(): Promise<void> {
  for (const [key, client] of activeLocks.entries()) {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [key]);
      client.release();
    } catch {
      /* best effort */
    }
    activeLocks.delete(key);
  }
}
