import { createHash, randomUUID } from "crypto";
import { pool } from "@/lib/db";
import { createBillingEntityId } from "@/lib/billing/ids";
import { logger } from "@/lib/logger";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";

const LOGIN_LOCK_THRESHOLD = Number(process.env.AUTH_LOGIN_LOCK_THRESHOLD ?? 10);
const LOGIN_LOCK_MINUTES = Number(process.env.AUTH_LOGIN_LOCK_MINUTES ?? 15);

export type UserAuthState = {
  userId: string;
  sessionVersion: number;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  lastLoginIp: string | null;
  lastLoginUserAgent: string | null;
  suspiciousLoginCount: number;
};

type SessionContext = {
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
  requestId?: string | null | undefined;
};

function mapAuthState(row: {
  userId: string;
  sessionVersion: number | string;
  failedLoginCount: number | string;
  lockedUntil: Date | string | null;
  lastLoginAt: Date | string | null;
  lastLoginIp: string | null;
  lastLoginUserAgent: string | null;
  suspiciousLoginCount: number | string;
}): UserAuthState {
  return {
    userId: row.userId,
    sessionVersion: Number(row.sessionVersion),
    failedLoginCount: Number(row.failedLoginCount),
    lockedUntil: row.lockedUntil ? new Date(row.lockedUntil) : null,
    lastLoginAt: row.lastLoginAt ? new Date(row.lastLoginAt) : null,
    lastLoginIp: row.lastLoginIp ?? null,
    lastLoginUserAgent: row.lastLoginUserAgent ?? null,
    suspiciousLoginCount: Number(row.suspiciousLoginCount)
  };
}

const localAuthStates = new Map<string, UserAuthState>();

function getOrCreateLocalAuthState(userId: string): UserAuthState {
  let state = localAuthStates.get(userId);
  if (!state) {
    state = {
      userId,
      sessionVersion: 1,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      lastLoginIp: null,
      lastLoginUserAgent: null,
      suspiciousLoginCount: 0
    };
    localAuthStates.set(userId, state);
  }
  return state;
}

async function getOrCreateAuthState(userId: string): Promise<UserAuthState> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return getOrCreateLocalAuthState(userId);
  }

  try {
    const result = await pool.query<{
      userId: string;
      sessionVersion: number | string;
      failedLoginCount: number | string;
      lockedUntil: Date | string | null;
      lastLoginAt: Date | string | null;
      lastLoginIp: string | null;
      lastLoginUserAgent: string | null;
      suspiciousLoginCount: number | string;
    }>(
      `INSERT INTO "UserAuthState" (
        "userId", "sessionVersion", "failedLoginCount", "suspiciousLoginCount", "createdAt", "updatedAt"
      ) VALUES ($1, 1, 0, 0, NOW(), NOW())
      ON CONFLICT ("userId")
      DO UPDATE SET "updatedAt" = "UserAuthState"."updatedAt"
      RETURNING
        "userId",
        "sessionVersion",
        "failedLoginCount",
        "lockedUntil",
        "lastLoginAt",
        "lastLoginIp",
        "lastLoginUserAgent",
        "suspiciousLoginCount"`,
      [userId]
    );

    return mapAuthState(result.rows[0]!);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        return getOrCreateLocalAuthState(userId);
      }
    }
    throw error;
  }
}

export async function getSessionVersion(userId: string) {
  const state = await getOrCreateAuthState(userId);
  return state.sessionVersion;
}

export async function assertUserLoginAllowed(userId: string) {
  const state = await getOrCreateAuthState(userId);
  if (state.lockedUntil && state.lockedUntil > new Date()) {
    const retryAfterMs = state.lockedUntil.getTime() - Date.now();
    return {
      allowed: false as const,
      retryAfterMs
    };
  }

  return {
    allowed: true as const,
    retryAfterMs: 0
  };
}

export async function recordLoginFailure(userId: string, context: SessionContext = {}) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const state = getOrCreateLocalAuthState(userId);
    state.failedLoginCount += 1;
    if (state.failedLoginCount >= LOGIN_LOCK_THRESHOLD) {
      state.lockedUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
    }
    return;
  }

  try {
    const result = await pool.query<{ failedLoginCount: string; lockedUntil: string | null }>(
      `UPDATE "UserAuthState"
        SET "failedLoginCount" = "failedLoginCount" + 1,
            "lockedUntil" = CASE
              WHEN "failedLoginCount" + 1 >= $2 THEN NOW() + ($3 || ' minutes')::interval
              ELSE NULL
            END,
            "lastSeenAt" = NOW(),
            "lastSeenIp" = COALESCE($4, "lastSeenIp"),
            "lastSeenUserAgent" = COALESCE($5, "lastSeenUserAgent"),
            "updatedAt" = NOW()
        WHERE "userId" = $1
        RETURNING "failedLoginCount", "lockedUntil"`,
      [userId, LOGIN_LOCK_THRESHOLD, String(LOGIN_LOCK_MINUTES), context.ipAddress ?? null, context.userAgent ?? null]
    );

    if (result.rowCount === 0) {
      await getOrCreateAuthState(userId);
      return recordLoginFailure(userId, context);
    }

    if (Number(result.rows[0]?.failedLoginCount ?? 0) >= LOGIN_LOCK_THRESHOLD) {
      await recordSecurityEvent({
        userId,
        eventType: "auth.login.locked",
        severity: "warn",
        ...(context.ipAddress ? {ipAddress: context.ipAddress} : {}),
        ...(context.userAgent ? {userAgent: context.userAgent} : {}),
        ...(context.requestId ? {requestId: context.requestId} : {}),
        metadata: {
          failedLoginCount: Number(result.rows[0]?.failedLoginCount ?? 0)
        }
      });
    }
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        const state = getOrCreateLocalAuthState(userId);
        state.failedLoginCount += 1;
        if (state.failedLoginCount >= LOGIN_LOCK_THRESHOLD) {
          state.lockedUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        }
        return;
      }
    }
    throw error;
  }
}

export async function recordLoginSuccess(userId: string, context: SessionContext = {}) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const state = getOrCreateLocalAuthState(userId);
    state.failedLoginCount = 0;
    state.lockedUntil = null;
    state.lastLoginAt = new Date();
    state.lastLoginIp = context.ipAddress ?? null;
    state.lastLoginUserAgent = context.userAgent ?? null;
    return {
      sessionVersion: state.sessionVersion
    };
  }

  const previous = await getOrCreateAuthState(userId);
  const suspicious =
    Boolean(previous.lastLoginIp && context.ipAddress && previous.lastLoginIp !== context.ipAddress) ||
    Boolean(previous.lastLoginUserAgent && context.userAgent && previous.lastLoginUserAgent !== context.userAgent);

  try {
    const result = await pool.query<{ sessionVersion: string }>(
      `UPDATE "UserAuthState"
        SET "failedLoginCount" = 0,
            "lockedUntil" = NULL,
            "lastLoginAt" = NOW(),
            "lastLoginIp" = $2,
            "lastLoginUserAgent" = $3,
            "lastSeenAt" = NOW(),
            "lastSeenIp" = $2,
            "lastSeenUserAgent" = $3,
            "suspiciousLoginCount" = CASE WHEN $4 THEN "suspiciousLoginCount" + 1 ELSE "suspiciousLoginCount" END,
            "updatedAt" = NOW()
        WHERE "userId" = $1
        RETURNING "sessionVersion"`,
      [userId, context.ipAddress ?? null, context.userAgent ?? null, suspicious]
    );

    if (result.rowCount === 0) {
      await getOrCreateAuthState(userId);
      return recordLoginSuccess(userId, context);
    }

    if (suspicious) {
      await recordSecurityEvent({
        userId,
        eventType: "auth.login.suspicious",
        severity: "warn",
        ...(context.ipAddress ? {ipAddress: context.ipAddress} : {}),
        ...(context.userAgent ? {userAgent: context.userAgent} : {}),
        ...(context.requestId ? {requestId: context.requestId} : {}),
        metadata: {
          previousIpAddress: previous.lastLoginIp,
          previousUserAgent: previous.lastLoginUserAgent
        }
      });
    }

    return {
      sessionVersion: Number(result.rows[0]?.sessionVersion ?? previous.sessionVersion)
    };
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        const state = getOrCreateLocalAuthState(userId);
        state.failedLoginCount = 0;
        state.lockedUntil = null;
        state.lastLoginAt = new Date();
        state.lastLoginIp = context.ipAddress ?? null;
        state.lastLoginUserAgent = context.userAgent ?? null;
        return {
          sessionVersion: state.sessionVersion
        };
      }
    }
    throw error;
  }
}

export async function invalidateUserSessions(userId: string, reason: string, context: SessionContext = {}) {
  try {
    const result = await pool.query<{ sessionVersion: string }>(
      `UPDATE "UserAuthState"
        SET "sessionVersion" = "sessionVersion" + 1,
            "updatedAt" = NOW()
        WHERE "userId" = $1
        RETURNING "sessionVersion"`,
      [userId]
    );

    if (result.rowCount === 0) {
      await getOrCreateAuthState(userId);
      return invalidateUserSessions(userId, reason, context);
    }

    await recordSecurityEvent({
      userId,
      eventType: "auth.session.invalidated",
      severity: "info",
      ...(context.ipAddress ? {ipAddress: context.ipAddress} : {}),
      ...(context.userAgent ? {userAgent: context.userAgent} : {}),
      ...(context.requestId ? {requestId: context.requestId} : {}),
      metadata: { reason, sessionVersion: Number(result.rows[0]?.sessionVersion ?? 0) }
    });

    return Number(result.rows[0]?.sessionVersion ?? 0);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        const state = getOrCreateLocalAuthState(userId);
        state.sessionVersion += 1;
        return state.sessionVersion;
      }
    }
    throw error;
  }
}

export async function markPasswordChanged(userId: string, context: SessionContext = {}) {
  try {
    await pool.query(
      `UPDATE "UserAuthState"
        SET "passwordChangedAt" = NOW(),
            "sessionVersion" = "sessionVersion" + 1,
            "updatedAt" = NOW()
        WHERE "userId" = $1`,
      [userId]
    );

    await recordSecurityEvent({
      userId,
      eventType: "auth.password.changed",
      severity: "info",
      ...(context.ipAddress ? {ipAddress: context.ipAddress} : {}),
      ...(context.userAgent ? {userAgent: context.userAgent} : {}),
      ...(context.requestId ? {requestId: context.requestId} : {})
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        const state = getOrCreateLocalAuthState(userId);
        state.sessionVersion += 1;
        return;
      }
    }
    throw error;
  }
}

export async function recordSecurityEvent(input: {
  userId?: string | null;
  eventType: string;
  severity: "info" | "warn" | "error";
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await pool.query(
      `INSERT INTO "SecurityEvent" (
        id, "userId", "eventType", severity, "ipAddress", "userAgent", "requestId", metadata, "createdAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())`,
      [
        createBillingEntityId("audit"),
        input.userId ?? null,
        input.eventType,
        input.severity,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.requestId ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      logger.warn("auth.security_event_skipped_database_unavailable", {
        eventType: input.eventType,
        severity: input.severity,
        requestId: input.requestId ?? null,
        error: error instanceof Error ? error.message : String(error)
      });
      return;
    }

    throw error;
  }
}

function hashNonce(nonce: string) {
  return createHash("sha256").update(nonce).digest("hex");
}

const localNonces = new Map<string, { scope: string; userId?: string | null; expiresAt: Date; consumedAt: Date | null }>();

export async function createSecurityNonce(input: {
  scope: string;
  userId?: string | null;
  requestId?: string | null;
  ttlMs?: number;
  metadata?: Record<string, unknown>;
}) {
  const nonce = randomUUID();
  const expiresAt = new Date(Date.now() + (input.ttlMs ?? 15 * 60 * 1000));

  try {
    await pool.query(
      `INSERT INTO "SecurityNonce" (
        id, scope, "userId", "nonceHash", "requestId", metadata, "expiresAt", "createdAt"
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())`,
      [
        createBillingEntityId("audit"),
        input.scope,
        input.userId ?? null,
        hashNonce(nonce),
        input.requestId ?? null,
        JSON.stringify(input.metadata ?? {}),
        expiresAt.toISOString()
      ]
    );

    return nonce;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        localNonces.set(hashNonce(nonce), {
          scope: input.scope,
          userId: input.userId ?? null,
          expiresAt,
          consumedAt: null
        });
        return nonce;
      }
    }
    throw error;
  }
}

export async function consumeSecurityNonce(input: {
  scope: string;
  nonce: string;
  userId?: string | null;
}) {
  try {
    const result = await pool.query<{ id: string }>(
      `UPDATE "SecurityNonce"
        SET "consumedAt" = NOW()
        WHERE scope = $1
          AND "nonceHash" = $2
          AND "consumedAt" IS NULL
          AND "expiresAt" > NOW()
          AND ($3::text IS NULL OR "userId" = $3)
        RETURNING id`,
      [input.scope, hashNonce(input.nonce), input.userId ?? null]
    );

    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      if (process.env.NODE_ENV !== "production") {
        const hashed = hashNonce(input.nonce);
        const entry = localNonces.get(hashed);
        if (
          entry &&
          entry.scope === input.scope &&
          !entry.consumedAt &&
          entry.expiresAt > new Date() &&
          (!input.userId || entry.userId === input.userId)
        ) {
          entry.consumedAt = new Date();
          return true;
        }
        return false;
      }
    }
    throw error;
  }
}
