import fs from "fs/promises";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { startOfUtcDay } from "@/lib/date";
import { pool } from "@/lib/db";
import {
  assertProductionPersistentFallback,
  ensureTable,
  hasSupabaseRestAccess,
  isDatabaseConfigured,
  isDatabaseUnavailable,
  supabaseRestRequest
} from "@/lib/shared-persistence";

type WarmupEvent = {
  userId: string;
  fromEmail: string;
  createdAt: string;
};

type WarmupStore = {
  events: WarmupEvent[];
};

const STORE_PATH =
  process.env.PACEREACH_WARMUP_STORE_PATH ||
  (process.env.NODE_ENV === "production"
    ? path.join(os.tmpdir(), ".pacereach-warmup-store.json")
    : path.join(process.cwd(), ".pacereach-warmup-store.json"));

const WARMUP_EVENT_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS "WarmupEvent" (
    id TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "WarmupEvent_userId_fromEmail_createdAt_idx"
    ON "WarmupEvent" ("userId", "fromEmail", "createdAt")`
];

let cachedStore: WarmupStore | null = null;

function emptyStore(): WarmupStore {
  return { events: [] };
}

async function ensureWarmupEventTable() {
  await ensureTable("WarmupEvent", WARMUP_EVENT_TABLE_SQL);
}

async function loadStore() {
  if (cachedStore) {
    return cachedStore;
  }

  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    cachedStore = JSON.parse(raw) as WarmupStore;
  } catch {
    cachedStore = emptyStore();
  }

  return cachedStore;
}

async function saveStore(store: WarmupStore) {
  cachedStore = store;
  try {
    await fs.writeFile(STORE_PATH, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  } catch {
    cachedStore = store;
  }
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export async function recordWarmupSend(userId: string, fromEmail: string) {
  const normalizedFromEmail = normalizeEmail(fromEmail);
  const createdAt = new Date().toISOString();

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    store.events.push({
      userId,
      fromEmail: normalizedFromEmail,
      createdAt
    });
    await saveStore(store);
    return;
  }

  try {
    await ensureWarmupEventTable();
    await pool.query(
      'INSERT INTO "WarmupEvent" (id, "userId", "fromEmail", "createdAt") VALUES ($1, $2, $3, $4)',
      [randomUUID(), userId, normalizedFromEmail, createdAt]
    );
    return;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      await supabaseRestRequest("WarmupEvent", {
        method: "POST",
        body: {
          id: randomUUID(),
          userId,
          fromEmail: normalizedFromEmail,
          createdAt
        }
      });
      return;
    } catch (error) {
      console.error("Supabase REST WarmupEvent write failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Recording warmup usage");

  const store = await loadStore();
  store.events.push({
    userId,
    fromEmail: normalizedFromEmail,
    createdAt
  });
  await saveStore(store);
}

export async function getWarmupUsageToday(userId: string, fromEmails: string[], now = new Date()) {
  const normalizedFromEmails = fromEmails.map(normalizeEmail);
  const dayStart = startOfUtcDay(now);
  const usage = new Map<string, number>();

  for (const fromEmail of normalizedFromEmails) {
    usage.set(fromEmail, 0);
  }

  if (normalizedFromEmails.length === 0) {
    return usage;
  }

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    for (const event of store.events) {
      if (event.userId !== userId) continue;
      const key = normalizeEmail(event.fromEmail);
      if (normalizedFromEmails.includes(key) && new Date(event.createdAt) >= dayStart) {
        usage.set(key, (usage.get(key) || 0) + 1);
      }
    }
    return usage;
  }

  try {
    await ensureWarmupEventTable();
    const result = await pool.query<{ fromEmail: string; count: string }>(
      `SELECT "fromEmail", COUNT(*)::int AS count
       FROM "WarmupEvent"
       WHERE "userId" = $1
       AND "fromEmail" = ANY($2::text[])
       AND "createdAt" >= $3
       GROUP BY "fromEmail"`,
      [userId, normalizedFromEmails, dayStart.toISOString()]
    );

    for (const row of result.rows) {
      usage.set(normalizeEmail(row.fromEmail), Number(row.count) || 0);
    }

    return usage;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const rows = await supabaseRestRequest<Array<{ fromEmail: string }>>("WarmupEvent", {
        query: new URLSearchParams({
          select: "fromEmail",
          userId: `eq.${userId}`,
          createdAt: `gte.${dayStart.toISOString()}`
        }).toString()
      });

      for (const row of rows) {
        const key = normalizeEmail(row.fromEmail);
        if (usage.has(key)) {
          usage.set(key, (usage.get(key) || 0) + 1);
        }
      }

      return usage;
    } catch (error) {
      console.error("Supabase REST WarmupEvent read failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Loading warmup usage");

  const store = await loadStore();
  for (const event of store.events) {
    if (event.userId !== userId) {
      continue;
    }

    const key = normalizeEmail(event.fromEmail);
    if (!usage.has(key)) {
      continue;
    }

    if (new Date(event.createdAt) >= dayStart) {
      usage.set(key, (usage.get(key) || 0) + 1);
    }
  }

  return usage;
}
