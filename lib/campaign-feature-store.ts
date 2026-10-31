import fs from "fs/promises";
import os from "os";
import path from "path";
import { pool } from "@/lib/db";
import type { CampaignAbTestConfig } from "@/lib/campaign-runtime";
import {
  assertProductionPersistentFallback,
  ensureTable,
  hasSupabaseRestAccess,
  isDatabaseConfigured,
  isDatabaseUnavailable,
  supabaseRestRequest
} from "@/lib/shared-persistence";

type CampaignFeatureConfig = {
  abTest: CampaignAbTestConfig | null;
};

type CampaignFeatureStore = {
  campaigns: Record<string, CampaignFeatureConfig>;
};

type CampaignFeatureRow = {
  campaignId: string;
  config: string;
};

const STORE_PATH =
  process.env.PACEREACH_CAMPAIGN_FEATURE_STORE_PATH ||
  (process.env.NODE_ENV === "production"
    ? path.join(os.tmpdir(), ".pacereach-campaign-features.json")
    : path.join(process.cwd(), ".pacereach-campaign-features.json"));

const CAMPAIGN_FEATURE_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS "CampaignFeatureConfig" (
    "campaignId" TEXT PRIMARY KEY,
    config TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`
];

let cachedStore: CampaignFeatureStore | null = null;

function emptyStore(): CampaignFeatureStore {
  return { campaigns: {} };
}

function defaultConfig(): CampaignFeatureConfig {
  return { abTest: null };
}

function normalizeConfig(value: unknown): CampaignFeatureConfig {
  if (!value || typeof value !== "object") {
    return defaultConfig();
  }

  const record = value as Record<string, unknown>;
  return {
    abTest: (record.abTest as CampaignAbTestConfig | null | undefined) ?? null
  };
}

async function ensureCampaignFeatureTable() {
  await ensureTable("CampaignFeatureConfig", CAMPAIGN_FEATURE_TABLE_SQL);
}

async function loadStore() {
  if (cachedStore) {
    return cachedStore;
  }

  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    cachedStore = JSON.parse(raw) as CampaignFeatureStore;
  } catch {
    cachedStore = emptyStore();
  }

  return cachedStore;
}

async function saveStore(store: CampaignFeatureStore) {
  cachedStore = store;
  try {
    await fs.writeFile(STORE_PATH, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  } catch {
    cachedStore = store;
  }
}

export async function getCampaignFeatureConfig(campaignId: string) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    return store.campaigns[campaignId] || defaultConfig();
  }

  try {
    await ensureCampaignFeatureTable();
    const result = await pool.query<CampaignFeatureRow>(
      'SELECT "campaignId", config FROM "CampaignFeatureConfig" WHERE "campaignId" = $1 LIMIT 1',
      [campaignId]
    );
    const row = result.rows[0];

    if (!row) {
      return defaultConfig();
    }

    return normalizeConfig(JSON.parse(row.config));
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const rows = await supabaseRestRequest<Array<{ campaignId: string; config: string }>>("CampaignFeatureConfig", {
        query: new URLSearchParams({
          select: "campaignId,config",
          campaignId: `eq.${campaignId}`,
          limit: "1"
        }).toString()
      });

      if (rows.length === 0) {
        return defaultConfig();
      }

      return normalizeConfig(JSON.parse(rows[0]?.config || "{}"));
    } catch (error) {
      console.error("Supabase REST CampaignFeatureConfig read failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Loading campaign feature config");

  const store = await loadStore();
  return store.campaigns[campaignId] || defaultConfig();
}

export async function saveCampaignFeatureConfig(campaignId: string, config: CampaignFeatureConfig) {
  const normalized = normalizeConfig(config);

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    store.campaigns[campaignId] = normalized;
    await saveStore(store);
    return;
  }

  const serialized = JSON.stringify(normalized);

  try {
    await ensureCampaignFeatureTable();
    await pool.query(
      `INSERT INTO "CampaignFeatureConfig" ("campaignId", config, "updatedAt")
       VALUES ($1, $2, $3)
       ON CONFLICT ("campaignId")
       DO UPDATE SET config = EXCLUDED.config, "updatedAt" = EXCLUDED."updatedAt"`,
      [campaignId, serialized, new Date().toISOString()]
    );
    return;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const existing = await supabaseRestRequest<Array<{ campaignId: string }>>("CampaignFeatureConfig", {
        query: new URLSearchParams({
          select: "campaignId",
          campaignId: `eq.${campaignId}`,
          limit: "1"
        }).toString()
      });

      if (existing.length > 0) {
        await supabaseRestRequest("CampaignFeatureConfig", {
          method: "PATCH",
          query: new URLSearchParams({ campaignId: `eq.${campaignId}` }).toString(),
          body: {
            config: serialized,
            updatedAt: new Date().toISOString()
          }
        });
        return;
      }

      await supabaseRestRequest("CampaignFeatureConfig", {
        method: "POST",
        body: {
          campaignId,
          config: serialized,
          updatedAt: new Date().toISOString()
        }
      });
      return;
    } catch (error) {
      console.error("Supabase REST CampaignFeatureConfig write failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Saving campaign feature config");

  const store = await loadStore();
  store.campaigns[campaignId] = normalizeConfig(config);
  await saveStore(store);
}
