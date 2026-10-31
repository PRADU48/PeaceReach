import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { recordMetric } from "@/lib/telemetry";
import { getRuntimeEnv } from "@/lib/env";
import { timingSafeStringEqual } from "@/lib/security";

export const BETA_MAX_LITE_USERS = getRuntimeEnv().BETA_MAX_LITE_USERS;
export const BETA_MAX_STARTER_USERS = getRuntimeEnv().BETA_MAX_STARTER_USERS;
export const BETA_MAX_TOTAL_USERS_V2 = getRuntimeEnv().BETA_MAX_TOTAL_USERS;
export const BETA_MAX_ACTIVE_USERS = BETA_MAX_TOTAL_USERS_V2;

export type BetaSeatAllocationResult =
  | { ok: true; allocated: true; activeSeats: number; waitlistActivated: boolean }
  | { ok: true; allocated: false; activeSeats: number; reason: "already_allocated" }
  | { ok: false; activeSeats: number; reason: "seat_limit_reached" };

/** V2 result type with per-plan breakdown */
export type BetaAccessResultV2 = {
  status: "accepted" | "waitlisted" | "already_exists";
  plan_type: "lite" | "starter";
  lite_count: number;
  starter_count: number;
  total_count: number;
};

function isDbBatchDispatcherEnabled(): boolean {
  return process.env.ENABLE_DB_BATCH_DISPATCHER === "true";
}

export async function hasBetaOverride(request: Request): Promise<boolean> {
  const env = getRuntimeEnv();
  if (env.NODE_ENV === "production") return false;
  const token = env.BETA_ADMIN_OVERRIDE_TOKEN;
  if (!token) return false;
  const candidate = request.headers.get("x-beta-admin-override");
  return Boolean(candidate && timingSafeStringEqual(candidate, token));
}

async function ensureBetaSeatSchema(client: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS "BetaSeatAllocation" (
      id text PRIMARY KEY,
      "userId" text NOT NULL UNIQUE REFERENCES "User"(id) ON DELETE CASCADE,
      email text NOT NULL,
      "isOverride" boolean NOT NULL DEFAULT false,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`
  );
  await client.query(
    `INSERT INTO system_config (id, registration_mode)
     VALUES (1, 'OPEN')
     ON CONFLICT (id) DO NOTHING`
  );
}

export async function allocateBetaSeatForUser(input: {
  userId: string;
  email: string;
  allowOverride: boolean;
  requestId?: string | null;
}): Promise<BetaSeatAllocationResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await ensureBetaSeatSchema(client);
    await client.query(`SELECT id FROM system_config WHERE id = 1 FOR UPDATE`);

    const alreadyRes = await client.query<{ userId: string }>(
      `SELECT "userId" FROM "BetaSeatAllocation" WHERE "userId" = $1 LIMIT 1`,
      [input.userId]
    );
    if (alreadyRes.rows[0]) {
      const countRes = await client.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "BetaSeatAllocation"`);
      await client.query("COMMIT");
      return { ok: true, allocated: false, activeSeats: Number(countRes.rows[0]?.count ?? 0), reason: "already_allocated" };
    }

    const countRes = await client.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "BetaSeatAllocation"`);
    const activeSeats = Number(countRes.rows[0]?.count ?? 0);
    if (activeSeats >= BETA_MAX_ACTIVE_USERS && !input.allowOverride) {
      await client.query(
        `UPDATE system_config SET registration_mode = 'WAITLIST', updated_at = NOW() WHERE id = 1 AND registration_mode = 'OPEN'`
      );
      await client.query("COMMIT");
      logger.warn("beta.seat_limit_reached", {
        activeSeats,
        maxSeats: BETA_MAX_ACTIVE_USERS,
        userId: input.userId,
        requestId: input.requestId ?? null
      });
      await recordMetric({
        category: "beta",
        name: "seat_limit_reached",
        metricType: "counter",
        value: 1
      });
      return { ok: false, activeSeats, reason: "seat_limit_reached" };
    }

    await client.query(
      `INSERT INTO "BetaSeatAllocation" (id, "userId", email, "isOverride")
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), input.userId, input.email.toLowerCase(), input.allowOverride]
    );

    const nextSeats = activeSeats + 1;
    let waitlistActivated = false;
    if (nextSeats >= BETA_MAX_ACTIVE_USERS) {
      const modeRes = await client.query<{ registration_mode: string }>(
        `UPDATE system_config
         SET registration_mode = 'WAITLIST', updated_at = NOW()
         WHERE id = 1 AND registration_mode = 'OPEN'
         RETURNING registration_mode`
      );
      waitlistActivated = modeRes.rows.length > 0;
    }
    await client.query("COMMIT");
    await recordMetric({
      category: "beta",
      name: "seat_allocated",
      metricType: "counter",
      value: 1,
      tags: {
        override: input.allowOverride ? "true" : "false"
      }
    });
    return {
      ok: true,
      allocated: true,
      activeSeats: nextSeats,
      waitlistActivated
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function countActiveBetaSeats(): Promise<number> {
  const client = await pool.connect();
  try {
    await ensureBetaSeatSchema(client);
    const result = await client.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "BetaSeatAllocation"`);
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    client.release();
  }
}

// ─── V2: Per-plan beta access using Supabase RPC ───────────────────

/**
 * Request beta access using the new `request_beta_access` Supabase RPC.
 * This enforces per-plan limits (15 Lite, 10 Starter, 25 total).
 * 
 * Falls back to the old `allocateBetaSeatForUser` when the feature flag is off.
 */
export async function requestBetaAccessV2(input: {
  userId: string;
  workspaceId: string;
  requestedPlan: "lite" | "starter";
  bypassLimits?: boolean;
}): Promise<BetaAccessResultV2> {
  const client = await pool.connect();
  try {
    const normalizedPlan = input.requestedPlan;
    if (normalizedPlan !== "lite" && normalizedPlan !== "starter") {
      throw new Error(`Invalid plan type: ${normalizedPlan}`);
    }

    if (input.bypassLimits) {
      // Direct insertion/upsert to bypass limits
      await client.query(
        `INSERT INTO beta_access (id, user_id, workspace_id, plan_type, status, accepted_at, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, 'accepted', now(), now(), now())
         ON CONFLICT (user_id, workspace_id) 
         DO UPDATE SET plan_type = $3, status = 'accepted', accepted_at = now(), updated_at = now()`,
        [input.userId, input.workspaceId, normalizedPlan]
      );

      // Now query counts to return the result object
      const countRes = await client.query<{ plan_type: string; count: string }>(
        `SELECT plan_type, COUNT(*)::text as count FROM beta_access WHERE status = 'accepted' GROUP BY plan_type`
      );
      const counts: Record<string, number> = {};
      for (const row of countRes.rows) {
        counts[row.plan_type] = Number(row.count);
      }
      const lite = counts["lite"] ?? 0;
      const starter = counts["starter"] ?? 0;
      const total = lite + starter;

      const rpcResult: BetaAccessResultV2 = {
        status: "accepted",
        plan_type: normalizedPlan,
        lite_count: lite,
        starter_count: starter,
        total_count: total
      };

      logger.info("beta.v2.access_requested_override", {
        userId: input.userId,
        plan: normalizedPlan,
        status: rpcResult.status,
        lite_count: rpcResult.lite_count,
        starter_count: rpcResult.starter_count,
        total_count: rpcResult.total_count
      });

      return rpcResult;
    }

    const result = await client.query<{ request_beta_access: BetaAccessResultV2 }>(
      `SELECT request_beta_access($1::uuid, $2::uuid, $3::text)`,
      [input.userId, input.workspaceId, normalizedPlan]
    );

    const rpcResult = result.rows[0]?.request_beta_access;
    if (!rpcResult) {
      throw new Error("request_beta_access RPC returned no result");
    }

    logger.info("beta.v2.access_requested", {
      userId: input.userId,
      plan: normalizedPlan,
      status: rpcResult.status,
      lite_count: rpcResult.lite_count,
      starter_count: rpcResult.starter_count,
      total_count: rpcResult.total_count
    });

    await recordMetric({
      category: "beta",
      name: `seat_${rpcResult.status}`,
      metricType: "counter",
      value: 1,
      tags: { plan: normalizedPlan }
    });

    return rpcResult;
  } finally {
    client.release();
  }
}

/**
 * Get per-plan beta capacity status (for admin dashboard / pre-checkout validation).
 */
export async function getBetaCapacityStatus(): Promise<{
  lite: { current: number; max: number; available: boolean };
  starter: { current: number; max: number; available: boolean };
  total: { current: number; max: number; available: boolean };
}> {
  const client = await pool.connect();
  try {
    if (isDbBatchDispatcherEnabled()) {
      const res = await client.query<{ plan_type: string; count: string }>(
        `SELECT plan_type, COUNT(*)::text as count FROM beta_access WHERE status = 'accepted' GROUP BY plan_type`
      );
      const counts: Record<string, number> = {};
      for (const row of res.rows) {
        counts[row.plan_type] = Number(row.count);
      }
      const lite = counts["lite"] ?? 0;
      const starter = counts["starter"] ?? 0;
      const total = lite + starter;
      return {
        lite: { current: lite, max: BETA_MAX_LITE_USERS, available: lite < BETA_MAX_LITE_USERS && total < BETA_MAX_TOTAL_USERS_V2 },
        starter: { current: starter, max: BETA_MAX_STARTER_USERS, available: starter < BETA_MAX_STARTER_USERS && total < BETA_MAX_TOTAL_USERS_V2 },
        total: { current: total, max: BETA_MAX_TOTAL_USERS_V2, available: total < BETA_MAX_TOTAL_USERS_V2 }
      };
    }

    // Fallback: old BetaSeatAllocation table (flat count, no per-plan breakdown)
    const seats = await countActiveBetaSeats();
    return {
      lite: { current: seats, max: BETA_MAX_ACTIVE_USERS, available: seats < BETA_MAX_ACTIVE_USERS },
      starter: { current: seats, max: BETA_MAX_ACTIVE_USERS, available: seats < BETA_MAX_ACTIVE_USERS },
      total: { current: seats, max: BETA_MAX_ACTIVE_USERS, available: seats < BETA_MAX_ACTIVE_USERS }
    };
  } finally {
    client.release();
  }
}
