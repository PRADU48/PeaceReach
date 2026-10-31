import fs from "fs/promises";
import os from "os";
import path from "path";
import { createHash, randomUUID } from "crypto";
import { pool } from "@/lib/db";
import {
  assertProductionPersistentFallback,
  ensureTable,
  hasSupabaseRestAccess,
  isDatabaseConfigured,
  isDatabaseUnavailable,
  supabaseRestRequest
} from "@/lib/shared-persistence";
import {
  normalizeDateForTimestampColumn,
  normalizeNullableDateForTimestampColumn,
  normalizeTimezone
} from "@/lib/timezone";
import { logger } from "@/lib/logger";

export type ComplianceRiskLevel = "low" | "medium" | "high" | "critical";

export type ComplianceProfile = {
  userId: string;
  email: string;
  riskScore: number;
  riskLevel: ComplianceRiskLevel;
  enforcementLevel: ComplianceRiskLevel;
  requiresEmailVerification: boolean;
  emailVerifiedAt: string | null;
  sendingRestricted: boolean;
  accountLocked: boolean;
  manualReviewRequired: boolean;
  sendLimitOverride: number | null;
  reasonSummary: string | null;
  triggerCodes: string[];
  lastEvaluatedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type ComplianceEvent = {
  id: string;
  userId: string | null;
  email: string | null;
  emailHash: string | null;
  domain: string | null;
  ipHash: string | null;
  fingerprintHash: string | null;
  eventType: string;
  riskDelta: number;
  reason: string;
  triggerCode: string | null;
  metadata: string | null;
  createdAt: string;
};

type VerificationTokenRecord = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
};

type LocalComplianceStore = {
  profiles: ComplianceProfile[];
  events: ComplianceEvent[];
  verificationTokens: VerificationTokenRecord[];
};

const COMPLIANCE_PROFILE_SQL = [
  `CREATE TABLE IF NOT EXISTS "ComplianceProfile" (
    "userId" TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    "riskScore" INTEGER NOT NULL DEFAULT 0,
    "riskLevel" TEXT NOT NULL DEFAULT 'low',
    "enforcementLevel" TEXT NOT NULL DEFAULT 'low',
    "requiresEmailVerification" BOOLEAN NOT NULL DEFAULT FALSE,
    "emailVerifiedAt" TIMESTAMPTZ NULL,
    "sendingRestricted" BOOLEAN NOT NULL DEFAULT FALSE,
    "accountLocked" BOOLEAN NOT NULL DEFAULT FALSE,
    "manualReviewRequired" BOOLEAN NOT NULL DEFAULT FALSE,
    "sendLimitOverride" INTEGER NULL,
    "reasonSummary" TEXT NULL,
    "triggerCodes" TEXT NULL,
    "lastEvaluatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "ComplianceProfile_riskLevel_idx"
    ON "ComplianceProfile" ("riskLevel")`
];

const COMPLIANCE_EVENT_SQL = [
  `CREATE TABLE IF NOT EXISTS "ComplianceEvent" (
    id TEXT PRIMARY KEY,
    "userId" TEXT NULL,
    email TEXT NULL,
    "emailHash" TEXT NULL,
    domain TEXT NULL,
    "ipHash" TEXT NULL,
    "fingerprintHash" TEXT NULL,
    "eventType" TEXT NOT NULL,
    "riskDelta" INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    "triggerCode" TEXT NULL,
    metadata TEXT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "ComplianceEvent_eventType_idx"
    ON "ComplianceEvent" ("eventType", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "ComplianceEvent_ipHash_idx"
    ON "ComplianceEvent" ("ipHash", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "ComplianceEvent_fingerprintHash_idx"
    ON "ComplianceEvent" ("fingerprintHash", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "ComplianceEvent_emailHash_idx"
    ON "ComplianceEvent" ("emailHash", "createdAt")`
];

const VERIFICATION_TOKEN_SQL = [
  `CREATE TABLE IF NOT EXISTS "ComplianceVerificationToken" (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "ComplianceVerificationToken_tokenHash_idx"
    ON "ComplianceVerificationToken" ("tokenHash")`
];

const LOCAL_STORE_PATH = path.join(
  process.env.PACEREACH_LOCAL_STATE_DIR || os.tmpdir() || process.cwd(),
  ".pacereach-compliance-store.json"
);

function parseCsvList(value: string | null | undefined) {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function serializeTriggers(value: string[]) {
  return Array.from(new Set(value)).join(",");
}

function normalizeProfile(row: Record<string, unknown>): ComplianceProfile {
  const createdAt = normalizeDateForTimestampColumn(row.createdAt || new Date(), "ComplianceProfile.createdAt");
  const updatedAt = normalizeDateForTimestampColumn(row.updatedAt || new Date(), "ComplianceProfile.updatedAt");
  const lastEvaluatedAt = normalizeDateForTimestampColumn(
    row.lastEvaluatedAt || new Date(),
    "ComplianceProfile.lastEvaluatedAt"
  );
  const emailVerifiedAt = normalizeNullableDateForTimestampColumn(
    row.emailVerifiedAt ?? null,
    "ComplianceProfile.emailVerifiedAt"
  );

  return {
    userId: String(row.userId),
    email: String(row.email),
    riskScore: Number(row.riskScore || 0),
    riskLevel: String(row.riskLevel || "low") as ComplianceRiskLevel,
    enforcementLevel: String(row.enforcementLevel || "low") as ComplianceRiskLevel,
    requiresEmailVerification: Boolean(row.requiresEmailVerification),
    emailVerifiedAt,
    sendingRestricted: Boolean(row.sendingRestricted),
    accountLocked: Boolean(row.accountLocked),
    manualReviewRequired: Boolean(row.manualReviewRequired),
    sendLimitOverride: row.sendLimitOverride === null || row.sendLimitOverride === undefined ? null : Number(row.sendLimitOverride),
    reasonSummary: row.reasonSummary ? String(row.reasonSummary) : null,
    triggerCodes: parseCsvList(typeof row.triggerCodes === "string" ? row.triggerCodes : null),
    lastEvaluatedAt,
    createdAt,
    updatedAt
  };
}

async function ensureComplianceTables() {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return;
  }
  await ensureTable("ComplianceProfile", COMPLIANCE_PROFILE_SQL);
  await ensureTable("ComplianceEvent", COMPLIANCE_EVENT_SQL);
  await ensureTable("ComplianceVerificationToken", VERIFICATION_TOKEN_SQL);
}

async function readLocalStore(): Promise<LocalComplianceStore> {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalComplianceStore>;
    return {
      profiles: (parsed.profiles || []).map(normalizeProfile),
      events: parsed.events || [],
      verificationTokens: parsed.verificationTokens || []
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return {
        profiles: [],
        events: [],
        verificationTokens: []
      };
    }
    throw error;
  }
}

async function writeLocalStore(store: LocalComplianceStore) {
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

async function updateLocalStore<T>(mutator: (store: LocalComplianceStore) => T | Promise<T>) {
  const store = await readLocalStore();
  const result = await mutator(store);
  await writeLocalStore(store);
  return result;
}

export function hashComplianceValue(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export async function getComplianceProfile(userId: string): Promise<ComplianceProfile | null> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await readLocalStore();
    return store.profiles.find((entry) => entry.userId === userId) || null;
  }

  try {
    await ensureComplianceTables();
    const result = await pool.query('SELECT * FROM "ComplianceProfile" WHERE "userId" = $1 LIMIT 1', [userId]);
    const row = result.rows[0];
    return row ? normalizeProfile(row) : null;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const rows = await supabaseRestRequest<Record<string, unknown>[]>("ComplianceProfile", {
      query: new URLSearchParams({
        select: "*",
        userId: `eq.${userId}`,
        limit: "1"
      }).toString()
    });
    return rows[0] ? normalizeProfile(rows[0]) : null;
  }

  assertProductionPersistentFallback("Loading compliance profile");
  const store = await readLocalStore();
  return store.profiles.find((entry) => entry.userId === userId) || null;
}

export async function upsertComplianceProfile(
  input: Omit<ComplianceProfile, "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  }
) {
  // Defensive guard: detect timezone-like drift in inbound fields before any DB call.
  // This allows common browser formats while rejecting malformed tokens early.
  for (const key of ["createdAt", "updatedAt", "lastEvaluatedAt", "emailVerifiedAt"] as const) {
    const value = input[key];
    if (typeof value === "string") {
      const token = value.match(/\b(?:gmt|utc)\s*[+-]\s*\d{1,2}(?::?\d{2})?\b/i);
      if (token) {
        const normalized = normalizeTimezone(token[0]);
        logger.info("compliance.timezone_token_normalized", {
          field: key,
          timezoneInput: token[0],
          timezoneNormalized: normalized.normalized
        });
      }
    }
  }

  const now = new Date().toISOString();
  const record = {
    ...input,
    triggerCodes: Array.from(new Set(input.triggerCodes)),
    emailVerifiedAt: normalizeNullableDateForTimestampColumn(input.emailVerifiedAt ?? null, "ComplianceProfile.emailVerifiedAt"),
    lastEvaluatedAt: normalizeDateForTimestampColumn(input.lastEvaluatedAt, "ComplianceProfile.lastEvaluatedAt"),
    createdAt: normalizeDateForTimestampColumn(input.createdAt || now, "ComplianceProfile.createdAt"),
    updatedAt: normalizeDateForTimestampColumn(input.updatedAt || now, "ComplianceProfile.updatedAt")
  };

  try {
    await ensureComplianceTables();
    await pool.query(
      `INSERT INTO "ComplianceProfile" (
        "userId", email, "riskScore", "riskLevel", "enforcementLevel", "requiresEmailVerification",
        "emailVerifiedAt", "sendingRestricted", "accountLocked", "manualReviewRequired",
        "sendLimitOverride", "reasonSummary", "triggerCodes", "lastEvaluatedAt", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16
      )
      ON CONFLICT ("userId") DO UPDATE SET
        email = EXCLUDED.email,
        "riskScore" = EXCLUDED."riskScore",
        "riskLevel" = EXCLUDED."riskLevel",
        "enforcementLevel" = EXCLUDED."enforcementLevel",
        "requiresEmailVerification" = EXCLUDED."requiresEmailVerification",
        "emailVerifiedAt" = EXCLUDED."emailVerifiedAt",
        "sendingRestricted" = EXCLUDED."sendingRestricted",
        "accountLocked" = EXCLUDED."accountLocked",
        "manualReviewRequired" = EXCLUDED."manualReviewRequired",
        "sendLimitOverride" = EXCLUDED."sendLimitOverride",
        "reasonSummary" = EXCLUDED."reasonSummary",
        "triggerCodes" = EXCLUDED."triggerCodes",
        "lastEvaluatedAt" = EXCLUDED."lastEvaluatedAt",
        "updatedAt" = EXCLUDED."updatedAt"`,
      [
        record.userId,
        record.email,
        record.riskScore,
        record.riskLevel,
        record.enforcementLevel,
        record.requiresEmailVerification,
        record.emailVerifiedAt,
        record.sendingRestricted,
        record.accountLocked,
        record.manualReviewRequired,
        record.sendLimitOverride,
        record.reasonSummary,
        serializeTriggers(record.triggerCodes),
        record.lastEvaluatedAt,
        record.createdAt,
        record.updatedAt
      ]
    );
    return record;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const payload = {
      userId: record.userId,
      email: record.email,
      riskScore: record.riskScore,
      riskLevel: record.riskLevel,
      enforcementLevel: record.enforcementLevel,
      requiresEmailVerification: record.requiresEmailVerification,
      emailVerifiedAt: record.emailVerifiedAt,
      sendingRestricted: record.sendingRestricted,
      accountLocked: record.accountLocked,
      manualReviewRequired: record.manualReviewRequired,
      sendLimitOverride: record.sendLimitOverride,
      reasonSummary: record.reasonSummary,
      triggerCodes: serializeTriggers(record.triggerCodes),
      lastEvaluatedAt: record.lastEvaluatedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    };
    const existing = await getComplianceProfile(record.userId);
    try {
      if (existing) {
        logger.info("compliance.profile_upsert_supabase_patch", {
          userId: record.userId,
          timezoneInput: input.createdAt ?? null,
          timezoneNormalized: record.createdAt
        });
        await supabaseRestRequest("ComplianceProfile", {
          method: "PATCH",
          query: new URLSearchParams({ userId: `eq.${record.userId}` }).toString(),
          body: payload
        });
      } else {
        await supabaseRestRequest("ComplianceProfile", {
          method: "POST",
          body: payload
        });
      }
    } catch (error) {
      logger.error("compliance.profile_upsert_supabase_failed", {
        userId: record.userId,
        payload,
        error
      });
      throw error;
    }
    return record;
  }

  assertProductionPersistentFallback("Saving compliance profile");
  return updateLocalStore((store) => {
    const existingIndex = store.profiles.findIndex((entry) => entry.userId === record.userId);
    const nextProfile = normalizeProfile(record);
    if (existingIndex >= 0) {
      store.profiles[existingIndex] = {
        ...store.profiles[existingIndex],
        ...nextProfile,
        ...(store.profiles[existingIndex]?.createdAt ? {createdAt: store.profiles[existingIndex].createdAt} : {})
      };
      return store.profiles[existingIndex];
    }

    store.profiles.push(nextProfile);
    return nextProfile;
  });
}

export async function recordComplianceEvent(
  input: Omit<ComplianceEvent, "id" | "createdAt"> & {
    id?: string;
    createdAt?: string;
  }
) {
  const record = {
    id: input.id || randomUUID(),
    userId: input.userId,
    email: input.email,
    emailHash: input.emailHash,
    domain: input.domain,
    ipHash: input.ipHash,
    fingerprintHash: input.fingerprintHash,
    eventType: input.eventType,
    riskDelta: input.riskDelta,
    reason: input.reason,
    triggerCode: input.triggerCode,
    metadata: input.metadata,
    createdAt: input.createdAt || new Date().toISOString()
  };

  try {
    await ensureComplianceTables();
    await pool.query(
      `INSERT INTO "ComplianceEvent" (
        id, "userId", email, "emailHash", domain, "ipHash", "fingerprintHash",
        "eventType", "riskDelta", reason, "triggerCode", metadata, "createdAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13
      )`,
      [
        record.id,
        record.userId,
        record.email,
        record.emailHash,
        record.domain,
        record.ipHash,
        record.fingerprintHash,
        record.eventType,
        record.riskDelta,
        record.reason,
        record.triggerCode,
        record.metadata,
        record.createdAt
      ]
    );
    return record;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    await supabaseRestRequest("ComplianceEvent", {
      method: "POST",
      body: record
    });
    return record;
  }

  assertProductionPersistentFallback("Recording compliance event");
  return updateLocalStore((store) => {
    store.events.push(record);
    return record;
  });
}

export async function countComplianceEvents(options: {
  eventType?: string;
  userId?: string | null;
  emailHash?: string | null;
  domain?: string | null;
  ipHash?: string | null;
  fingerprintHash?: string | null;
  since?: Date;
}) {
  const filters = [
    { column: "eventType", value: options.eventType },
    { column: "userId", value: options.userId },
    { column: "emailHash", value: options.emailHash },
    { column: "domain", value: options.domain },
    { column: "ipHash", value: options.ipHash },
    { column: "fingerprintHash", value: options.fingerprintHash }
  ].filter((entry) => entry.value);

  try {
    await ensureComplianceTables();
    const conditions: string[] = [];
    const values: unknown[] = [];

    for (const filter of filters) {
      values.push(filter.value);
      conditions.push(`"${filter.column}" = $${values.length}`);
    }

    if (options.since) {
      values.push(options.since.toISOString());
      conditions.push(`"createdAt" >= $${values.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await pool.query(`SELECT COUNT(*)::int AS count FROM "ComplianceEvent" ${where}`, values);
    return Number(result.rows[0]?.count || 0);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const params = new URLSearchParams({ select: "id" });
    if (options.eventType) params.set("eventType", `eq.${options.eventType}`);
    if (options.userId) params.set("userId", `eq.${options.userId}`);
    if (options.emailHash) params.set("emailHash", `eq.${options.emailHash}`);
    if (options.domain) params.set("domain", `eq.${options.domain}`);
    if (options.ipHash) params.set("ipHash", `eq.${options.ipHash}`);
    if (options.fingerprintHash) params.set("fingerprintHash", `eq.${options.fingerprintHash}`);
    if (options.since) params.set("createdAt", `gte.${options.since.toISOString()}`);
    const rows = await supabaseRestRequest<Array<{ id: string }>>("ComplianceEvent", {
      query: params.toString()
    });
    return rows.length;
  }

  assertProductionPersistentFallback("Counting compliance events");
  const store = await readLocalStore();
  return store.events.filter((entry) => {
    if (options.eventType && entry.eventType !== options.eventType) return false;
    if (options.userId && entry.userId !== options.userId) return false;
    if (options.emailHash && entry.emailHash !== options.emailHash) return false;
    if (options.domain && entry.domain !== options.domain) return false;
    if (options.ipHash && entry.ipHash !== options.ipHash) return false;
    if (options.fingerprintHash && entry.fingerprintHash !== options.fingerprintHash) return false;
    if (options.since && new Date(entry.createdAt) < options.since) return false;
    return true;
  }).length;
}

export async function createComplianceVerificationToken(userId: string) {
  const rawToken = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  const record: VerificationTokenRecord = {
    id: randomUUID(),
    userId,
    tokenHash: hashComplianceValue(rawToken) || rawToken,
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString(),
    usedAt: null,
    createdAt: new Date().toISOString()
  };

  try {
    await ensureComplianceTables();
    await pool.query(
      `INSERT INTO "ComplianceVerificationToken" (id, "userId", "tokenHash", "expiresAt", "usedAt", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [record.id, record.userId, record.tokenHash, record.expiresAt, record.usedAt, record.createdAt]
    );
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }

    if (hasSupabaseRestAccess()) {
      await supabaseRestRequest("ComplianceVerificationToken", {
        method: "POST",
        body: record
      });
    } else {
      assertProductionPersistentFallback("Creating compliance verification token");
      await updateLocalStore((store) => {
        store.verificationTokens.push(record);
      });
    }
  }

  return rawToken;
}

export async function consumeComplianceVerificationToken(token: string) {
  const tokenHash = hashComplianceValue(token) || token;

  try {
    await ensureComplianceTables();
    const result = await pool.query(
      `SELECT * FROM "ComplianceVerificationToken"
       WHERE "tokenHash" = $1
       ORDER BY "createdAt" DESC
       LIMIT 1`,
      [tokenHash]
    );
    const row = result.rows[0] as VerificationTokenRecord | undefined;
    if (!row) {
      return null;
    }

    const expiresAt = new Date(row.expiresAt);
    if (row.usedAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return null;
    }

    await pool.query('UPDATE "ComplianceVerificationToken" SET "usedAt" = $1 WHERE id = $2', [
      new Date().toISOString(),
      row.id
    ]);

    return { userId: row.userId };
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const rows = await supabaseRestRequest<VerificationTokenRecord[]>("ComplianceVerificationToken", {
      query: new URLSearchParams({
        select: "*",
        tokenHash: `eq.${tokenHash}`,
        order: "createdAt.desc",
        limit: "1"
      }).toString()
    });
    const row = rows[0];
    if (!row) {
      return null;
    }

    const expiresAt = new Date(row.expiresAt);
    if (row.usedAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return null;
    }

    await supabaseRestRequest("ComplianceVerificationToken", {
      method: "PATCH",
      query: new URLSearchParams({ id: `eq.${row.id}` }).toString(),
      body: {
        usedAt: new Date().toISOString()
      }
    });

    return { userId: row.userId };
  }

  assertProductionPersistentFallback("Verifying compliance token");
  return updateLocalStore((store) => {
    const record = store.verificationTokens.find((entry) => entry.tokenHash === tokenHash);
    if (!record) {
      return null;
    }

    const expiresAt = new Date(record.expiresAt);
    if (record.usedAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return null;
    }

    record.usedAt = new Date().toISOString();
    return { userId: record.userId };
  });
}
