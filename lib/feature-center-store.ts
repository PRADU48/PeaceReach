import fs from "fs/promises";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { pool } from "@/lib/db";
import {
  assertProductionPersistentFallback,
  ensureTable,
  hasSupabaseRestAccess,
  isDatabaseConfigured,
  isDatabaseUnavailable,
  supabaseRestRequest
} from "@/lib/shared-persistence";

type TeamMember = {
  email: string;
  role: string;
};

type TeamWorkspaceConfig = {
  teamName: string;
  seats: number;
  members: TeamMember[];
  updatedAt: string;
};

type TrackingDomainConfig = {
  domain: string;
  status: "pending" | "verified";
  notes: string;
  updatedAt: string;
};

type AbExperiment = {
  id: string;
  name: string;
  hypothesis: string;
  subjectA: string;
  subjectB: string;
  bodyA: string;
  bodyB: string;
  status: "draft" | "running";
  createdAt: string;
};

type AutomationRule = {
  id: string;
  name: string;
  trigger: string;
  action: string;
  status: "active" | "paused";
  createdAt: string;
};

type ApiToken = {
  id: string;
  name: string;
  token: string;
  createdAt: string;
};

type WebhookEndpoint = {
  id: string;
  label: string;
  url: string;
  eventType: string;
  status: "active" | "paused";
  createdAt: string;
};

type WhiteLabelReport = {
  id: string;
  clientName: string;
  brandName: string;
  summary: string;
  status: "draft" | "ready";
  createdAt: string;
};

type FeatureWorkspace = {
  teamWorkspace: TeamWorkspaceConfig | null;
  trackingDomain: TrackingDomainConfig | null;
  experiments: AbExperiment[];
  automationRules: AutomationRule[];
  apiTokens: ApiToken[];
  webhookEndpoints: WebhookEndpoint[];
  reports: WhiteLabelReport[];
};

type FeatureStore = {
  users: Record<string, FeatureWorkspace>;
};

type FeatureWorkspaceRow = {
  userId: string;
  data: string;
};

const STORE_PATH =
  process.env.PACEREACH_FEATURE_STORE_PATH ||
  (process.env.NODE_ENV === "production"
    ? path.join(os.tmpdir(), ".pacereach-feature-center.json")
    : path.join(process.cwd(), ".pacereach-feature-center.json"));

const FEATURE_WORKSPACE_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS "FeatureWorkspace" (
    "userId" TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`
];

let cachedStore: FeatureStore | null = null;

function emptyWorkspace(): FeatureWorkspace {
  return {
    teamWorkspace: null,
    trackingDomain: null,
    experiments: [],
    automationRules: [],
    apiTokens: [],
    webhookEndpoints: [],
    reports: []
  };
}

function normalizeWorkspace(workspace: Partial<FeatureWorkspace> | null | undefined): FeatureWorkspace {
  return {
    teamWorkspace: workspace?.teamWorkspace ?? null,
    trackingDomain: workspace?.trackingDomain ?? null,
    experiments: workspace?.experiments ?? [],
    automationRules: workspace?.automationRules ?? [],
    apiTokens: workspace?.apiTokens ?? [],
    webhookEndpoints: workspace?.webhookEndpoints ?? [],
    reports: workspace?.reports ?? []
  };
}

function normalizeStore(store: Partial<FeatureStore> | null | undefined): FeatureStore {
  return {
    users: store?.users ?? {}
  };
}

async function ensureFeatureWorkspaceTable() {
  await ensureTable("FeatureWorkspace", FEATURE_WORKSPACE_TABLE_SQL);
}

async function loadStore() {
  if (cachedStore) {
    return cachedStore;
  }

  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    cachedStore = normalizeStore(JSON.parse(raw) as Partial<FeatureStore>);
  } catch {
    cachedStore = normalizeStore(null);
  }

  return cachedStore;
}

async function saveStore(store: FeatureStore) {
  cachedStore = store;
  try {
    await fs.writeFile(STORE_PATH, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  } catch {
    cachedStore = store;
  }
}

async function getWorkspaceForUserFromDurableStore(userId: string) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    return normalizeWorkspace(store.users[userId]);
  }

  try {
    await ensureFeatureWorkspaceTable();
    const result = await pool.query<FeatureWorkspaceRow>(
      'SELECT "userId", data FROM "FeatureWorkspace" WHERE "userId" = $1 LIMIT 1',
      [userId]
    );
    const row = result.rows[0];
    if (!row) {
      return emptyWorkspace();
    }

    return normalizeWorkspace(JSON.parse(row.data) as Partial<FeatureWorkspace>);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const rows = await supabaseRestRequest<Array<{ userId: string; data: string }>>("FeatureWorkspace", {
        query: new URLSearchParams({
          select: "userId,data",
          userId: `eq.${userId}`,
          limit: "1"
        }).toString()
      });

      if (rows.length === 0) {
        return emptyWorkspace();
      }

      return normalizeWorkspace(JSON.parse(rows[0]?.data || "{}") as Partial<FeatureWorkspace>);
    } catch (error) {
      console.error("Supabase REST FeatureWorkspace read failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Loading feature workspace");

  const store = await loadStore();
  return normalizeWorkspace(store.users[userId]);
}

async function saveWorkspaceForUser(userId: string, workspace: FeatureWorkspace) {
  const normalized = normalizeWorkspace(workspace);

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const store = await loadStore();
    store.users[userId] = normalized;
    await saveStore(store);
    return;
  }

  const serialized = JSON.stringify(normalized);

  try {
    await ensureFeatureWorkspaceTable();
    await pool.query(
      `INSERT INTO "FeatureWorkspace" ("userId", data, "updatedAt")
       VALUES ($1, $2, $3)
       ON CONFLICT ("userId")
       DO UPDATE SET data = EXCLUDED.data, "updatedAt" = EXCLUDED."updatedAt"`,
      [userId, serialized, new Date().toISOString()]
    );
    return;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const existing = await supabaseRestRequest<Array<{ userId: string }>>("FeatureWorkspace", {
        query: new URLSearchParams({
          select: "userId",
          userId: `eq.${userId}`,
          limit: "1"
        }).toString()
      });

      if (existing.length > 0) {
        await supabaseRestRequest("FeatureWorkspace", {
          method: "PATCH",
          query: new URLSearchParams({ userId: `eq.${userId}` }).toString(),
          body: {
            data: serialized,
            updatedAt: new Date().toISOString()
          }
        });
        return;
      }

      await supabaseRestRequest("FeatureWorkspace", {
        method: "POST",
        body: {
          userId,
          data: serialized,
          updatedAt: new Date().toISOString()
        }
      });
      return;
    } catch (error) {
      console.error("Supabase REST FeatureWorkspace write failed, using local fallback:", error instanceof Error ? error.message : error);
    }
  }

  assertProductionPersistentFallback("Saving feature workspace");

  const store = normalizeStore(await loadStore());
  store.users[userId] = normalizeWorkspace(workspace);
  await saveStore(store);
}

async function updateWorkspace<T>(userId: string, mutator: (workspace: FeatureWorkspace) => T | Promise<T>) {
  const workspace = normalizeWorkspace(await getWorkspaceForUserFromDurableStore(userId));
  const cloned = normalizeWorkspace(JSON.parse(JSON.stringify(workspace)) as Partial<FeatureWorkspace>);
  const result = await mutator(cloned);
  await saveWorkspaceForUser(userId, cloned);
  return result;
}

export async function getFeatureWorkspace(userId: string) {
  return getWorkspaceForUserFromDurableStore(userId);
}

export async function upsertTeamWorkspace(
  userId: string,
  input: { teamName: string; seats: number; members: TeamMember[] }
) {
  return updateWorkspace(userId, (workspace) => {
    workspace.teamWorkspace = {
      teamName: input.teamName,
      seats: input.seats,
      members: input.members,
      updatedAt: new Date().toISOString()
    };
    return workspace.teamWorkspace;
  });
}

export async function upsertTrackingDomain(
  userId: string,
  input: { domain: string; status: "pending" | "verified"; notes: string }
) {
  return updateWorkspace(userId, (workspace) => {
    workspace.trackingDomain = {
      domain: input.domain,
      status: input.status,
      notes: input.notes,
      updatedAt: new Date().toISOString()
    };
    return workspace.trackingDomain;
  });
}

export async function createExperiment(
  userId: string,
  input: Omit<AbExperiment, "id" | "createdAt">
) {
  return updateWorkspace(userId, (workspace) => {
    const experiment = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...input
    } satisfies AbExperiment;

    workspace.experiments.unshift(experiment);
    return experiment;
  });
}

export async function createAutomationRule(
  userId: string,
  input: Omit<AutomationRule, "id" | "createdAt">
) {
  return updateWorkspace(userId, (workspace) => {
    const rule = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...input
    } satisfies AutomationRule;

    workspace.automationRules.unshift(rule);
    return rule;
  });
}

export async function createApiToken(userId: string, name: string) {
  return updateWorkspace(userId, (workspace) => {
    const token = {
      id: randomUUID(),
      name,
      token: `otl_${randomUUID().replace(/-/g, "")}`,
      createdAt: new Date().toISOString()
    } satisfies ApiToken;

    workspace.apiTokens.unshift(token);
    return token;
  });
}

export async function createWebhookEndpoint(
  userId: string,
  input: Omit<WebhookEndpoint, "id" | "createdAt">
) {
  return updateWorkspace(userId, (workspace) => {
    const webhook = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...input
    } satisfies WebhookEndpoint;

    workspace.webhookEndpoints.unshift(webhook);
    return webhook;
  });
}

export async function createWhiteLabelReport(
  userId: string,
  input: Omit<WhiteLabelReport, "id" | "createdAt">
) {
  return updateWorkspace(userId, (workspace) => {
    const report = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...input
    } satisfies WhiteLabelReport;

    workspace.reports.unshift(report);
    return report;
  });
}
