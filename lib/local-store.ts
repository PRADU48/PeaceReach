import fs from "fs/promises";
import path from "path";
import os from "os";
import { createHash, randomBytes, randomUUID } from "crypto";
import { dbClient } from "@/lib/drizzle-client";
import { pool } from "@/lib/db";
import { startOfUtcDay, startOfUtcMonth } from "@/lib/date";
import { isPrivilegedDevEmail } from "@/lib/dev-access";
import {
  getPlanById,
  getPlanUsageLimits,
  getSubscriptionActivationBaseDate,
  getSubscriptionExpiryDate,
  hasAccessibleSubscription
} from "@/lib/plan-limits";
import { deriveSubscriptionEntitlement } from "@/lib/payment-entitlements";
import { getPromoCodeFromPaymentNotes } from "@/lib/payment-promotions";
import type { PaymentStatus } from "@/lib/payment-types";
import { isPlanAccessibleInSaas, isPlanPurchasable } from "@/lib/plan-availability";
import { getCampaignFeatureConfig } from "@/lib/campaign-feature-store";
import { buildWarmupLane, getVariantContent } from "@/lib/campaign-runtime";
import { getWarmupUsageToday, recordWarmupSend } from "@/lib/warmup-store";
import { decryptValue, encryptValue } from "@/lib/crypto";
import { LEGAL_ACCEPTANCE_VERSION } from "@/lib/legal";

type CampaignStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "COMPLETED" | "FAILED";
import { isDatabaseConfigured } from "@/lib/shared-persistence";
import { OUTFLO_PLAYBOOKS } from "@/lib/outreach-playbooks";
import { sendCampaignEmail } from "@/lib/mailer";
import { personalizeContent } from "@/lib/personalization";

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  (process.env.NODE_ENV === "production" ? undefined : process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

type StoreUser = {
  id: string;
  email: string;
  passwordHash: string | null;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: string | null;
  legalAcceptanceState: string | null;
  termsAcceptedAt: string | null;
  privacyAcceptedAt: string | null;
  legalVersion: string | null;
  trialActive: boolean;
  trialStartedAt: string | null;
  promoCodeUsed: string | null;
  promoCodeUsedAt: string | null;
  createdAt: string;
};

type StoreTemplate = {
  id: string;
  userId: string;
  name: string;
  subject: string;
  message: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
};

type StoreCampaign = {
  id: string;
  userId: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type StoreRecipient = {
  id: string;
  campaignId: string;
  email: string;
  name: string | null;
  company: string | null;
  status: string;
  createdAt: string;
};

type StoreFollowUp = {
  id: string;
  campaignId: string;
  step: number;
  delayDays: number;
  subject: string;
  message: string;
};

type StoreSmtpAccount = {
  id?: string | undefined;
  userId: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
  createdAt: string;
  updatedAt: string;
};

type StorePayment = {
  id: string;
  userId: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  planId?: string | null | undefined;
  razorpaySignature?: string | null | undefined;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  notes?: string | null | undefined;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

type StorePaymentSession = {
  id: string;
  userId: string;
  razorpayOrderId: string;
  planId: string | null;
  amount: number;
  currency: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string | undefined;
};

type StoreEmailJob = {
  id: string;
  userId: string;
  campaignId: string;
  recipientId: string;
  step: number;
  subjectSnapshot: string;
  messageSnapshot: string;
  sendAt: string;
  status: string;
  attempts: number;
  sentAt: string | null;
  providerId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

function deriveCampaignTerminalStatus(
  jobs: Array<{
    status: string;
  }>
): CampaignStatus | null {
  const activeJobs = jobs.filter((job) => ["PENDING", "PROCESSING"].includes(job.status)).length;
  if (activeJobs > 0) {
    return null;
  }

  const failedJobs = jobs.filter((job) => job.status === "FAILED").length;
  const sentJobs = jobs.filter((job) => job.status === "SENT").length;

  if (failedJobs === 0 && sentJobs === 0) {
    return null;
  }

  return failedJobs > 0 ? "FAILED" : "COMPLETED";
}

function getBlockedJobReason(
  jobs: Array<{
    status: string;
    error?: string | null;
  }>
) {
  const blockedJob = jobs.find(
    (job) =>
      ["PENDING", "PROCESSING"].includes(job.status) &&
      typeof job.error === "string" &&
      job.error.trim().length > 0
  );

  return blockedJob?.error?.trim() || null;
}

type StoreEmailLog = {
  id: string;
  userId: string;
  campaignId: string;
  recipientId: string | null;
  step: number;
  toEmail: string;
  subject: string;
  createdAt: string;
  status: string;
  providerId: string | null;
  error: string | null;
};

type StoreUsageEvent = {
  id: string;
  userId: string;
  campaignId: string | null;
  recipientId: string | null;
  step: number | null;
  eventType: string;
  createdAt: string;
};

type StorePasswordResetToken = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
};

type LocalStore = {
  users: StoreUser[];
  templates: StoreTemplate[];
  campaigns: StoreCampaign[];
  recipients: StoreRecipient[];
  followUps: StoreFollowUp[];
  smtpAccounts: StoreSmtpAccount[];
  paymentSessions: StorePaymentSession[];
  payments: StorePayment[];
  emailJobs: StoreEmailJob[];
  emailLogs: StoreEmailLog[];
  usageEvents: StoreUsageEvent[];
  passwordResetTokens: StorePasswordResetToken[];
};

type CurrentUserRecord = {
  id: string;
  email: string;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: Date | null;
  legalAcceptanceState: string | null;
  legalVersion: string | null;
  termsAcceptedAt: Date | null;
  privacyAcceptedAt: Date | null;
  trialActive: boolean;
};

type AuthUserRecord = CurrentUserRecord & {
  passwordHash: string | null;
};

type SmtpAccountRecord = {
  id?: string | undefined;
  userId: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
  createdAt?: Date | string | undefined;
  updatedAt?: Date | string | undefined;
};

type PaymentRecord = {
  id: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function hashInboxKey(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function hashResetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function generatePasswordResetToken() {
  return randomBytes(32).toString("base64url");
}

function pickSmtpAccountForJobLocal(
  accounts: SmtpAccountRecord[],
  campaignId: string,
  recipientId: string
) {
  if (accounts.length === 0) {
    return null;
  }

  if (accounts.length === 1) {
    return accounts[0];
  }

  const index = hashInboxKey(`${campaignId}:${recipientId}`) % accounts.length;
  return accounts[index];
}

async function pickEligibleSmtpAccountLocal(
  accounts: SmtpAccountRecord[],
  input: {
    userId: string;
    campaignId: string;
    recipientId: string;
    planId?: string | null;
  }
) {
  if (accounts.length === 0) {
    return null;
  }

  const plan = getPlanById(input.planId);
  const defaultAccount = pickSmtpAccountForJobLocal(accounts, input.campaignId, input.recipientId);
  if (!plan || !plan.capabilities.warmup) {
    return defaultAccount;
  }

  const usage = await getWarmupUsageToday(
    input.userId,
    accounts.map((account) => account.fromEmail)
  );
  const ranked = [...accounts];
  const preferredIndex = defaultAccount
    ? ranked.findIndex((account) => account.fromEmail === defaultAccount.fromEmail)
    : -1;

  if (preferredIndex > 0) {
    const [preferred] = ranked.splice(preferredIndex, 1);
    if (preferred) ranked.unshift(preferred);
  }

  for (const account of ranked) {
    const lane = buildWarmupLane(plan, {
      fromEmail: account.fromEmail,
      connectedAt: account.createdAt ?? account.updatedAt ?? null,
      usedToday: usage.get(account.fromEmail.trim().toLowerCase()) || 0
    });

    if (lane.remainingToday > 0) {
      return account;
    }
  }

  return null;
}

function applyDevAccess<T extends { email: string; currentPlanId: string | null; subscriptionStatus: string | null; subscriptionExpiresAt: Date | null; legalAcceptanceState?: string | null; legalVersion?: string | null; termsAcceptedAt?: Date | null; privacyAcceptedAt?: Date | null; trialActive?: boolean }>(record: T | null): T | null {
  if (!record) return record;
  if (isPrivilegedDevEmail(record.email)) {
    const requestedPlan = process.env.DEV_PLAN_ID || "starter";
    const plan = isPlanAccessibleInSaas(requestedPlan) ? requestedPlan : "starter";
    return {
      ...record,
      currentPlanId: plan,
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date("2099-12-31T00:00:00.000Z"),
      legalAcceptanceState: "accepted",
      legalVersion: LEGAL_ACCEPTANCE_VERSION,
      termsAcceptedAt: record.termsAcceptedAt || new Date("2026-06-05T00:00:00.000Z"),
      privacyAcceptedAt: record.privacyAcceptedAt || new Date("2026-06-05T00:00:00.000Z"),
      trialActive: false
    };
  }

  return record;
}

function ensureDevSeeds(store: LocalStore): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  let modified = false;
  const devAccounts = [
    { id: "dev-user-001", email: "dev@example.com" },
    { id: "admin-user-001", email: "admin@example.com" },
    { id: "demo-user-001", email: "demo@example.com" }
  ];

  for (const dev of devAccounts) {
    const existing = store.users.find((u) => u.email.toLowerCase() === dev.email.toLowerCase());
    if (!existing) {
      store.users.push({
        id: dev.id,
        email: dev.email,
        passwordHash: "$2a$10$WNNdVtISJ.eXTFrOXWxgC.0F9/2GyF7vlU9Rcch.lknYzi6JSnt.6",
        currentPlanId: "starter",
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: "2099-12-31T00:00:00.000Z",
        legalAcceptanceState: "accepted",
        termsAcceptedAt: "2026-06-05T00:00:00.000Z",
        privacyAcceptedAt: "2026-06-05T00:00:00.000Z",
        legalVersion: LEGAL_ACCEPTANCE_VERSION,
        trialActive: false,
        trialStartedAt: null,
        promoCodeUsed: null,
        promoCodeUsedAt: null,
        createdAt: "2026-06-05T00:00:00.000Z"
      });
      modified = true;
    } else {
      if (
        existing.currentPlanId !== "starter" ||
        existing.subscriptionStatus !== "ACTIVE" ||
        existing.legalAcceptanceState !== "accepted"
      ) {
        existing.currentPlanId = "starter";
        existing.subscriptionStatus = "ACTIVE";
        existing.subscriptionExpiresAt = "2099-12-31T00:00:00.000Z";
        existing.legalAcceptanceState = "accepted";
        existing.legalVersion = LEGAL_ACCEPTANCE_VERSION;
        existing.termsAcceptedAt = existing.termsAcceptedAt || "2026-06-05T00:00:00.000Z";
        existing.privacyAcceptedAt = existing.privacyAcceptedAt || "2026-06-05T00:00:00.000Z";
        existing.trialActive = false;
        modified = true;
      }
    }

    const existingMailbox = store.smtpAccounts.find((a) => a.userId === dev.id);
    const envDevPass = (process.env.DEV_SMTP_PASS || process.env.DEV_SMTP_PASSWORD || process.env.TRANSACTIONAL_SMTP_PASSWORD || "").replace(/\s+/g, "");
    const isTargetDev = dev.email.toLowerCase() === "admin@example.com" || dev.email.toLowerCase() === (process.env.DEV_EMAIL || "").toLowerCase();

    if (isTargetDev && envDevPass) {
      const host = process.env.DEV_SMTP_HOST || "smtp.gmail.com";
      const port = Number(process.env.DEV_SMTP_PORT || "465");
      const secure = process.env.DEV_SMTP_SECURE !== "false";
      if (!existingMailbox) {
        store.smtpAccounts.push({
          id: `mailbox-${dev.id}`,
          userId: dev.id,
          host,
          port,
          username: dev.email,
          encryptedPassword: encryptValue(envDevPass),
          fromEmail: dev.email,
          secure,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        modified = true;
      } else if (existingMailbox.host === "gmail" || existingMailbox.port === 443) {
        existingMailbox.host = host;
        existingMailbox.port = port;
        existingMailbox.username = dev.email;
        existingMailbox.encryptedPassword = encryptValue(envDevPass);
        existingMailbox.fromEmail = dev.email;
        existingMailbox.secure = secure;
        existingMailbox.updatedAt = new Date().toISOString();
        modified = true;
      } else {
        try {
          decryptValue(existingMailbox.encryptedPassword);
        } catch {
          existingMailbox.encryptedPassword = encryptValue(envDevPass);
          modified = true;
        }
      }
    }
  }

  return modified;
}

type CampaignInput = {
  name: string;
  subject: string;
  message: string;
  scheduledAt: Date | null;
  recipients: Array<{ email: string; name: string | null; company: string | null }>;
  followUps: Array<{ step: number; delayDays: number; subject: string; message: string }>;
};

// Prefer an env override. In production serverless environments the project
// directory may be read-only (EROFS). Use a writable tmp dir in that case so
// fallback store operations don't crash when the primary DB is unavailable.
const STORE_PATH =
  process.env.PACEREACH_LOCAL_STORE_PATH ||
  (process.env.NODE_ENV === "production"
    ? path.join(os.tmpdir(), ".pacereach-local-store.json")
    : path.join(process.cwd(), ".pacereach-local-store.json"));

// If writes are not possible we keep an in-memory store to avoid EROFS crashes.
let inMemoryStore: LocalStore | null = null;
const USE_PRIMARY_DB =
  process.env.NODE_ENV === "production"
    ? true
    : process.env.FORCE_PRIMARY_DB === "true" || isDatabaseConfigured();

function emptyStore(): LocalStore {
  return {
    users: [],
    templates: [],
    campaigns: [],
    recipients: [],
    followUps: [],
    smtpAccounts: [],
    paymentSessions: [],
    payments: [],
    emailJobs: [],
    emailLogs: [],
    usageEvents: [],
    passwordResetTokens: []
  };
}

function normalizeStore(store: Partial<LocalStore> | null | undefined): LocalStore {
  const base = emptyStore();
  return {
    ...base,
    ...store,
    users: store?.users ?? base.users,
    templates: store?.templates ?? base.templates,
    campaigns: store?.campaigns ?? base.campaigns,
    recipients: store?.recipients ?? base.recipients,
    followUps: store?.followUps ?? base.followUps,
    smtpAccounts: store?.smtpAccounts ?? base.smtpAccounts,
    paymentSessions: store?.paymentSessions ?? base.paymentSessions,
    payments: store?.payments ?? base.payments,
    emailJobs: store?.emailJobs ?? base.emailJobs,
    emailLogs: store?.emailLogs ?? base.emailLogs,
    usageEvents: store?.usageEvents ?? base.usageEvents,
    passwordResetTokens: store?.passwordResetTokens ?? base.passwordResetTokens
  };
}

let cachedStore: LocalStore | null = null;
let lastFileMtimeMs = 0;
let usageLedgerSupportCache: boolean | null = null;

async function loadStore(): Promise<LocalStore> {
  if (inMemoryStore) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Unsafe in-memory persistence is disabled in production");
    }
    return inMemoryStore;
  }

  try {
    let shouldRead = !cachedStore;
    try {
      const stat = await fs.stat(STORE_PATH);
      if (!cachedStore || stat.mtimeMs !== lastFileMtimeMs) {
        shouldRead = true;
        lastFileMtimeMs = stat.mtimeMs;
      }
    } catch {
      shouldRead = true;
    }

    if (shouldRead) {
      const raw = await fs.readFile(STORE_PATH, "utf8");
      cachedStore = normalizeStore(JSON.parse(raw) as Partial<LocalStore>);
    }
  } catch (error) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        `Unsafe local-store read fallback is disabled in production: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    if (!cachedStore) {
      cachedStore = emptyStore();
      lastFileMtimeMs = Date.now();
    }
  }

  if (process.env.NODE_ENV !== "production" && cachedStore) {
    const seeded = ensureDevSeeds(cachedStore);
    if (seeded) {
      void saveStore(cachedStore).catch(() => {});
    }
  }

  return cachedStore || emptyStore();
}

async function saveStore(store: LocalStore) {
  cachedStore = store;
  try {
    await fs.writeFile(STORE_PATH, `${JSON.stringify(store, null, 2)}\n`, "utf8");
    try {
      const stat = await fs.stat(STORE_PATH);
      lastFileMtimeMs = stat.mtimeMs;
    } catch {
      lastFileMtimeMs = Date.now();
    }
  } catch (error) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        `Unsafe local-store write fallback is disabled in production: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    inMemoryStore = store;
  }
}

async function updateStore<T>(mutator: (store: LocalStore) => T | Promise<T>): Promise<T> {
  // Always bypass in-memory cache in updateStore so mutator works on latest on-disk state
  cachedStore = null;
  const store = normalizeStore(await loadStore());
  const cloned = normalizeStore(JSON.parse(JSON.stringify(store)) as Partial<LocalStore>);
  const result = await mutator(cloned);
  await saveStore(cloned);
  return result;
}

function isDatabaseUnavailable(error: unknown) {
  if (!(error instanceof Error)) return false;

  const errRecord = error as unknown as Record<string, unknown>;
  const code = typeof errRecord.code === "string" ? errRecord.code : "";
  const name = typeof errRecord.name === "string" ? errRecord.name : "";
  const message = typeof error.message === "string" ? error.message : "";
  const stack = typeof error.stack === "string" ? error.stack : "";

  if (["EPERM", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT"].includes(code)) return true;
  if (name === "AggregateError") return true;

  return /Runtime environment validation failed.*(DATABASE_URL|SUPABASE_DB_URL)|Database configuration is missing|DATABASE_URL or SUPABASE_DB_URL is required|DATABASE_URL is required|Can't reach database server|connect ECONNREFUSED|ECONNREFUSED|connect EPERM|EPERM|AggregateError|ENOTFOUND|tenant\/user|P1001|P1010|P1003|P2021|P2025/i.test(
    `${message}\n${stack}`
  );
}

function hasSupabaseRestAccess() {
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

function assertProductionPersistentFallback(operation: string) {
  if (process.env.NODE_ENV === "production" && !hasSupabaseRestAccess()) {
    throw new Error(`${operation} requires a working database or SUPABASE_SERVICE_ROLE_KEY in production`);
  }
}

function getSupabaseRestHeaders() {
  if (!SUPABASE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  }

  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json"
  };
}

async function supabaseRestRequest<T>(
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

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers: {
      ...getSupabaseRestHeaders(),
      ...(options.prefer ? { Prefer: options.prefer } : {})
    }
  };
  if (options.body) init.body = JSON.stringify(options.body);
  const response = await fetch(requestUrl, init);

  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(`Supabase REST ${options.method ?? "GET"} ${table} failed: ${response.status} ${responseText}`);
  }

  if (!responseText) {
    return undefined as T;
  }

  return JSON.parse(responseText) as T;
}

type SupabaseUserRecord = {
  id: string;
  email: string;
  passwordHash: string | null;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: string | null;
  legalAcceptanceState: string | null;
  termsAcceptedAt: string | null;
  privacyAcceptedAt: string | null;
  legalVersion: string | null;
  trialActive?: boolean | null | undefined;
};

async function getSupabaseUserByEmail(email: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const query = new URLSearchParams({
    select: "id,email,passwordHash,currentPlanId,subscriptionStatus,subscriptionExpiresAt,legalAcceptanceState,termsAcceptedAt,privacyAcceptedAt,legalVersion,trialActive",
    email: `eq.${email}`
  });

  const users = await supabaseRestRequest<SupabaseUserRecord[]>("User", {
    query: query.toString()
  });

  return users[0] ?? null;
}

async function getSupabaseUserById(userId: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const query = new URLSearchParams({
    select: "id,email,currentPlanId,subscriptionStatus,subscriptionExpiresAt,legalAcceptanceState,termsAcceptedAt,privacyAcceptedAt,legalVersion,trialActive",
    id: `eq.${userId}`
  });

  const users = await supabaseRestRequest<
    Array<
      Pick<
        SupabaseUserRecord,
        | "id"
        | "email"
        | "currentPlanId"
        | "subscriptionStatus"
        | "subscriptionExpiresAt"
        | "legalAcceptanceState"
        | "termsAcceptedAt"
        | "privacyAcceptedAt"
        | "legalVersion"
        | "trialActive"
      >
    >
  >("User", {
    query: query.toString()
  });

  return users[0] ?? null;
}

async function createSupabaseUser(
  email: string,
  passwordHash: string | null,
  legalAcceptance?: { acceptedAt: Date }
) {
  const created = await supabaseRestRequest<SupabaseUserRecord[]>("User", {
    method: "POST",
    prefer: "return=representation",
    body: {
      id: randomUUID(),
      email,
      passwordHash,
      currentPlanId: null,
      subscriptionStatus: null,
      subscriptionExpiresAt: null,
      legalAcceptanceState: legalAcceptance ? "accepted" : "pending",
      termsAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
      privacyAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
      legalVersion: legalAcceptance ? LEGAL_ACCEPTANCE_VERSION : null
    }
  });

  return created[0] ?? null;
}

async function getSupabasePasswordResetTokenByHash(tokenHash: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const tokens = await supabaseRestRequest<StorePasswordResetToken[]>("PasswordResetToken", {
    query: new URLSearchParams({
      select: "id,userId,tokenHash,expiresAt,usedAt,createdAt",
      tokenHash: `eq.${tokenHash}`,
      limit: "1"
    }).toString()
  });

  return tokens[0] ?? null;
}

async function getSupabaseSmtpAccountsByUserId(userId: string) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  const records = await supabaseRestRequest<StoreSmtpAccount[]>("SmtpAccount", {
    query: new URLSearchParams({
      select: "id,userId,host,port,username,encryptedPassword,fromEmail,secure,createdAt,updatedAt",
      userId: `eq.${userId}`,
      order: "createdAt.asc"
    }).toString()
  });

  return records.map((record) => ({
    id: record.id,
    userId: record.userId,
    host: record.host,
    port: record.port,
    username: record.username,
    encryptedPassword: record.encryptedPassword,
    fromEmail: record.fromEmail,
    secure: record.secure,
    createdAt: record.createdAt ? new Date(record.createdAt) : undefined,
    updatedAt: record.updatedAt ? new Date(record.updatedAt) : undefined
  })) as SmtpAccountRecord[];
}

async function getSupabaseCampaignById(userId: string, campaignId: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const campaigns = await supabaseRestRequest<StoreCampaign[]>("Campaign", {
    query: new URLSearchParams({
      select: "id,userId,name,subject,message,status,scheduledAt,createdAt,updatedAt",
      id: `eq.${campaignId}`,
      userId: `eq.${userId}`,
      limit: "1"
    }).toString()
  });

  return campaigns[0] ?? null;
}

async function getSupabaseCampaignsByUserId(userId: string, limit?: number) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  const params = new URLSearchParams({
    select: "id,userId,name,subject,message,status,scheduledAt,createdAt,updatedAt",
    userId: `eq.${userId}`,
    order: "createdAt.desc"
  });

  if (typeof limit === "number") {
    params.set("limit", String(Math.max(1, Math.trunc(limit))));
  }

  return supabaseRestRequest<StoreCampaign[]>("Campaign", {
    query: params.toString()
  });
}

async function getSupabaseRecipientsByCampaignId(campaignId: string) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  return supabaseRestRequest<StoreRecipient[]>("Recipient", {
    query: new URLSearchParams({
      select: "id,campaignId,email,name,company,status,createdAt",
      campaignId: `eq.${campaignId}`,
      order: "createdAt.asc"
    }).toString()
  });
}

async function getSupabaseFollowUpsByCampaignId(campaignId: string) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  return supabaseRestRequest<StoreFollowUp[]>("FollowUp", {
    query: new URLSearchParams({
      select: "id,campaignId,step,delayDays,subject,message",
      campaignId: `eq.${campaignId}`,
      order: "step.asc"
    }).toString()
  });
}

async function getSupabaseEmailJobsByCampaignId(campaignId: string) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  return supabaseRestRequest<StoreEmailJob[]>("EmailJob", {
    query: new URLSearchParams({
      select: "id,userId,campaignId,recipientId,step,subjectSnapshot,messageSnapshot,sendAt,status,attempts,sentAt,providerId,error,createdAt,updatedAt",
      campaignId: `eq.${campaignId}`,
      order: "step.asc,sendAt.asc"
    }).toString()
  });
}

async function getSupabaseEmailLogsByCampaignId(campaignId: string, limit = 300) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  return supabaseRestRequest<StoreEmailLog[]>("EmailLog", {
    query: new URLSearchParams({
      select: "id,userId,campaignId,recipientId,step,toEmail,subject,createdAt,status,providerId,error",
      campaignId: `eq.${campaignId}`,
      order: "createdAt.desc",
      limit: String(limit)
    }).toString()
  });
}

async function countSupabaseSentEmailLogsForUser(userId: string, createdAfter: Date) {
  if (!hasSupabaseRestAccess()) {
    return 0;
  }

  if (await hasUsageLedgerSupport()) {
    return countSupabaseUsageEventsForUser(userId, createdAfter);
  }

  const rows = await supabaseRestRequest<Array<{ id: string }>>("EmailLog", {
    query: new URLSearchParams({
      select: "id",
      userId: `eq.${userId}`,
      status: "eq.SENT",
      createdAt: `gte.${createdAfter.toISOString()}`
    }).toString()
  });

  return rows.length;
}

async function getSupabaseRecipientById(recipientId: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const recipients = await supabaseRestRequest<StoreRecipient[]>("Recipient", {
    query: new URLSearchParams({
      select: "id,campaignId,email,name,company,status,createdAt",
      id: `eq.${recipientId}`,
      limit: "1"
    }).toString()
  });

  return recipients[0] ?? null;
}

async function getSupabasePendingEmailJobs(limit: number) {
  if (!hasSupabaseRestAccess()) {
    return [];
  }

  return supabaseRestRequest<StoreEmailJob[]>("EmailJob", {
    query: new URLSearchParams({
      select: "id,userId,campaignId,recipientId,step,subjectSnapshot,messageSnapshot,sendAt,status,attempts,sentAt,providerId,error,createdAt,updatedAt",
      status: "eq.PENDING",
      sendAt: `lte.${new Date().toISOString()}`,
      order: "sendAt.asc",
      limit: String(limit)
    }).toString()
  });
}

async function getSupabasePaymentSessionByOrderId(razorpayOrderId: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const sessions = await supabaseRestRequest<StorePaymentSession[]>("PaymentSession", {
    query: new URLSearchParams({
      select: "id,userId,razorpayOrderId,planId,amount,currency,status,expiresAt,createdAt",
      razorpayOrderId: `eq.${razorpayOrderId}`,
      limit: "1"
    }).toString()
  });

  return sessions[0] ?? null;
}

async function getSupabaseLatestCapturedPaymentForUser(userId: string) {
  if (!hasSupabaseRestAccess()) {
    return null;
  }

  const payments = await supabaseRestRequest<StorePayment[]>("Payment", {
    query: new URLSearchParams({
      select: "id,userId,razorpayOrderId,razorpayPaymentId,planId,amount,currency,status,method,error,createdAt,updatedAt",
      userId: `eq.${userId}`,
      status: "eq.CAPTURED",
      order: "createdAt.desc",
      limit: "1"
    }).toString()
  });

  return payments[0] ?? null;
}

async function hasUsageLedgerSupport() {
  if (usageLedgerSupportCache !== null) {
    return usageLedgerSupportCache;
  }

  if (!hasSupabaseRestAccess()) {
    try {
      await dbClient.$queryRaw`SELECT 1 FROM "UsageEvent" LIMIT 1`;
      usageLedgerSupportCache = true;
      return true;
    } catch (error) {
      console.error("DB UsageEvent support check failed:", error instanceof Error ? error.message : error);
      usageLedgerSupportCache = false;
      return false;
    }
  }

  try {
    await supabaseRestRequest<Array<{ id: string }>>("UsageEvent", {
      query: new URLSearchParams({
        select: "id",
        limit: "1"
      }).toString()
    });
    usageLedgerSupportCache = true;
    return true;
  } catch (error) {
    console.error("Supabase REST UsageEvent support check failed:", error instanceof Error ? error.message : error);
    usageLedgerSupportCache = false;
    return false;
  }
}

async function countSupabaseUsageEventsForUser(userId: string, createdAfter: Date) {
  if (!hasSupabaseRestAccess()) {
    return 0;
  }

  const rows = await supabaseRestRequest<Array<{ id: string }>>("UsageEvent", {
    query: new URLSearchParams({
      select: "id",
      userId: `eq.${userId}`,
      eventType: "eq.EMAIL_SENT",
      createdAt: `gte.${createdAfter.toISOString()}`
    }).toString()
  });

  return rows.length;
}

export async function createUsageEventForSend(input: {
  userId: string;
  campaignId: string | null;
  recipientId: string | null;
  step: number | null;
  createdAt?: Date;
}) {
  const timestamp = (input.createdAt ?? new Date()).toISOString();

  try {
    await dbClient.$queryRaw(
      'INSERT INTO "UsageEvent" (id, "userId", "campaignId", "recipientId", step, "eventType", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7)',
      randomUUID(),
      input.userId,
      input.campaignId,
      input.recipientId,
      input.step,
      "EMAIL_SENT",
      timestamp
    );
    return;
  } catch (error) {
    console.error("Primary DB createUsageEventForSend failed:", error instanceof Error ? error.message : error);
  }

  if (hasSupabaseRestAccess()) {
    const supported = await hasUsageLedgerSupport();
    if (supported) {
      await supabaseRestRequest("UsageEvent", {
        method: "POST",
        body: {
          id: randomUUID(),
          userId: input.userId,
          campaignId: input.campaignId,
          recipientId: input.recipientId,
          step: input.step,
          eventType: "EMAIL_SENT",
          createdAt: timestamp
        }
      });
      return;
    }
  }

  await updateStore((store) => {
    store.usageEvents.push({
      id: randomUUID(),
      userId: input.userId,
      campaignId: input.campaignId,
      recipientId: input.recipientId,
      step: input.step,
      eventType: "EMAIL_SENT",
      createdAt: timestamp
    });
  });
}

export async function canSafelyDeleteHistoryInProduction() {
  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  if (process.env.ENABLE_SAFE_HISTORY_DELETE !== "true") {
    return false;
  }

  return hasUsageLedgerSupport();
}

async function ensureSupabaseDefaultTemplates(userId: string) {
  const existing = await supabaseRestRequest<Array<{ id: string }>>("Template", {
    query: new URLSearchParams({
      select: "id",
      userId: `eq.${userId}`
    }).toString()
  });

  if (existing.length > 0) {
    return;
  }

  const now = new Date().toISOString();
  await supabaseRestRequest("Template", {
    method: "POST",
    prefer: "return=representation",
    body: OUTFLO_PLAYBOOKS.map((template) => ({
      id: randomUUID(),
      userId,
      name: template.name,
      subject: template.subject,
      message: template.message,
      isDefault: true,
      updatedAt: now
    }))
  });
}

async function withFallback<T>(primaryCall: () => Promise<T>, fallbackCall: () => Promise<T>) {
  if (!USE_PRIMARY_DB) {
    return fallbackCall();
  }

  try {
    return await primaryCall();
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }

    if (process.env.NODE_ENV === "production") {
      throw new Error(
        `Primary DB unavailable and local fallback is blocked in production to prevent auth/billing state drift: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    console.error("Primary DB unavailable, using fallback store in non-production:", error instanceof Error ? error.message : error);

    return fallbackCall();
  }
}

export async function getUserByEmail(email: string): Promise<CurrentUserRecord | null> {
  const result = await withFallback(
    async () => {
      const user = await dbClient.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          currentPlanId: true,
          subscriptionStatus: true,
          subscriptionExpiresAt: true,
          legalAcceptanceState: true,
          legalVersion: true,
          termsAcceptedAt: true,
          privacyAcceptedAt: true,
          trialActive: true
        }
      });

      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    },
    async () => {
      assertProductionPersistentFallback("Loading user by email");

      if (hasSupabaseRestAccess()) {
        const user = await getSupabaseUserByEmail(email);
        if (!user) return null;

        return {
          id: user.id,
          email: user.email,
          currentPlanId: user.currentPlanId,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
          legalAcceptanceState: user.legalAcceptanceState ?? null,
          legalVersion: user.legalVersion ?? null,
          termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
          privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
          trialActive: user.trialActive === true
        };
      }

      const store = await loadStore();
      const user = store.users.find((entry) => entry.email.toLowerCase() === email.toLowerCase());
      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    }
  );

  return applyDevAccess(result as CurrentUserRecord | null) as CurrentUserRecord | null;
}

export async function getAuthUserByEmail(email: string): Promise<AuthUserRecord | null> {
  const result = await withFallback(
    async () => {
      const user = await dbClient.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          currentPlanId: true,
          subscriptionStatus: true,
          subscriptionExpiresAt: true
        }
      });

      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    },
    async () => {
      assertProductionPersistentFallback("Loading auth user");

      if (hasSupabaseRestAccess()) {
        const user = await getSupabaseUserByEmail(email);
        if (!user) return null;

        return {
          id: user.id,
          email: user.email,
          passwordHash: user.passwordHash,
          currentPlanId: user.currentPlanId,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
          legalAcceptanceState: user.legalAcceptanceState ?? null,
          legalVersion: user.legalVersion ?? null,
          termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
          privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
          trialActive: user.trialActive === true
        };
      }

      const store = await loadStore();
      const user = store.users.find((entry) => entry.email.toLowerCase() === email.toLowerCase());
      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    }
  );

  if (!result) {
    if (process.env.NODE_ENV !== "production" && isPrivilegedDevEmail(email)) {
      const devUserId = email === "dev@example.com" ? "dev-user-001" : email === "demo@example.com" ? "demo-user-001" : "admin-user-001";
      return applyDevAccess({
        id: devUserId,
        email,
        passwordHash: "$2a$10$WNNdVtISJ.eXTFrOXWxgC.0F9/2GyF7vlU9Rcch.lknYzi6JSnt.6",
        currentPlanId: "starter",
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: new Date("2099-12-31T00:00:00.000Z"),
        legalAcceptanceState: "accepted",
        legalVersion: LEGAL_ACCEPTANCE_VERSION,
        termsAcceptedAt: new Date("2026-06-05T00:00:00.000Z"),
        privacyAcceptedAt: new Date("2026-06-05T00:00:00.000Z"),
        trialActive: false
      } as AuthUserRecord) as AuthUserRecord;
    }
    return null;
  }
  return applyDevAccess(result as AuthUserRecord) as AuthUserRecord;
}

async function ensurePasswordResetTokenTable() {
  try {
    await dbClient.$queryRaw(`
      CREATE TABLE IF NOT EXISTS "PasswordResetToken" (
        id TEXT PRIMARY KEY,
        "userId" TEXT NOT NULL,
        "tokenHash" TEXT NOT NULL,
        "expiresAt" TIMESTAMP NOT NULL,
        "usedAt" TIMESTAMP NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await dbClient.$queryRaw(
      'CREATE UNIQUE INDEX IF NOT EXISTS "PasswordResetToken_tokenHash_key" ON "PasswordResetToken" ("tokenHash")'
    );
    await dbClient.$queryRaw(
      'CREATE INDEX IF NOT EXISTS "PasswordResetToken_userId_createdAt_idx" ON "PasswordResetToken" ("userId", "createdAt")'
    );
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }
}

export async function createPasswordResetToken(userId: string) {
  const plainToken = generatePasswordResetToken();
  const tokenHash = hashResetToken(plainToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);

  await ensurePasswordResetTokenTable();

  await withFallback(
    async () => {
      await dbClient.$queryRaw(
        'INSERT INTO "PasswordResetToken" (id, "userId", "tokenHash", "expiresAt", "usedAt", "createdAt") VALUES ($1, $2, $3, $4, $5, $6)',
        randomUUID(),
        userId,
        tokenHash,
        expiresAt.toISOString(),
        null,
        now.toISOString()
      );
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("PasswordResetToken", {
          method: "POST",
          body: {
            id: randomUUID(),
            userId,
            tokenHash,
            expiresAt: expiresAt.toISOString(),
            usedAt: null,
            createdAt: now.toISOString()
          }
        });
        return;
      }

      await updateStore((store) => {
        store.passwordResetTokens.push({
          id: randomUUID(),
          userId,
          tokenHash,
          expiresAt: expiresAt.toISOString(),
          usedAt: null,
          createdAt: now.toISOString()
        });
      });
    }
  );

  return plainToken;
}

export async function consumePasswordResetToken(token: string) {
  const tokenHash = hashResetToken(token);

  await ensurePasswordResetTokenTable();

  return withFallback(
    async () => {
      const rows = await dbClient.$queryRaw(
        'SELECT id, "userId", "expiresAt", "usedAt" FROM "PasswordResetToken" WHERE "tokenHash" = $1 LIMIT 1',
        tokenHash
      );
      const record = Array.isArray(rows) ? rows[0] as { id: string; userId: string; expiresAt: string | Date; usedAt: string | Date | null } | undefined : undefined;
      if (!record) {
        return null;
      }

      const expiresAt = new Date(record.expiresAt);
      if (record.usedAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
        return null;
      }

      await dbClient.$queryRaw(
        'UPDATE "PasswordResetToken" SET "usedAt" = $1 WHERE id = $2',
        new Date().toISOString(),
        record.id
      );

      return { userId: record.userId };
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        const record = await getSupabasePasswordResetTokenByHash(tokenHash);
        if (!record) {
          return null;
        }

        const expiresAt = new Date(record.expiresAt);
        if (record.usedAt || Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
          return null;
        }

        await supabaseRestRequest("PasswordResetToken", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${record.id}` }).toString(),
          body: {
            usedAt: new Date().toISOString()
          }
        });

        return { userId: record.userId };
      }

      return updateStore((store) => {
        const record = store.passwordResetTokens.find((entry) => entry.tokenHash === tokenHash);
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
  );
}

export async function updateUserPassword(userId: string, passwordHash: string) {
  return withFallback<any>(
    async () =>
      dbClient.user.update({
        where: { id: userId },
        data: {
          passwordHash
        }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("User", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${userId}` }).toString(),
          body: {
            passwordHash
          }
        });
        return;
      }

      await updateStore((store) => {
        const user = store.users.find((entry) => entry.id === userId);
        if (!user) {
          throw new Error("User not found");
        }

        user.passwordHash = passwordHash;
      });
    }
  );
}

export async function getUserById(userId: string): Promise<CurrentUserRecord | null> {
  const result = await withFallback(
    async () => {
      const user = await dbClient.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          currentPlanId: true,
          subscriptionStatus: true,
          subscriptionExpiresAt: true,
          legalAcceptanceState: true,
          legalVersion: true,
          termsAcceptedAt: true,
          privacyAcceptedAt: true,
          trialActive: true
        }
      });

      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    },
    async () => {
      assertProductionPersistentFallback("Loading user by id");

      if (hasSupabaseRestAccess()) {
        const user = await getSupabaseUserById(userId);
        if (!user) return null;

        return {
          id: user.id,
          email: user.email,
          currentPlanId: user.currentPlanId,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
          legalAcceptanceState: user.legalAcceptanceState ?? null,
          legalVersion: user.legalVersion ?? null,
          termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
          privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
          trialActive: user.trialActive === true
        };
      }

      const store = await loadStore();
      const user = store.users.find((entry) => entry.id === userId);
      if (!user) return null;

      return {
        id: user.id,
        email: user.email,
        currentPlanId: user.currentPlanId,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null,
        legalAcceptanceState: user.legalAcceptanceState ?? null,
        legalVersion: user.legalVersion ?? null,
        termsAcceptedAt: user.termsAcceptedAt ? new Date(user.termsAcceptedAt) : null,
        privacyAcceptedAt: user.privacyAcceptedAt ? new Date(user.privacyAcceptedAt) : null,
        trialActive: user.trialActive === true
      };
    }
  );

  if (!result && process.env.NODE_ENV !== "production") {
    if (userId === "dev-user-001" || userId === "admin-user-001" || userId === "demo-user-001") {
      const email = userId === "dev-user-001" ? "dev@example.com" : userId === "demo-user-001" ? "demo@example.com" : "admin@example.com";
      return applyDevAccess({
        id: userId,
        email,
        currentPlanId: "starter",
        subscriptionStatus: "ACTIVE",
        subscriptionExpiresAt: new Date("2099-12-31T00:00:00.000Z"),
        legalAcceptanceState: "accepted",
        legalVersion: LEGAL_ACCEPTANCE_VERSION,
        termsAcceptedAt: new Date("2026-06-05T00:00:00.000Z"),
        privacyAcceptedAt: new Date("2026-06-05T00:00:00.000Z"),
        trialActive: false
      } as CurrentUserRecord);
    }
  }

  return applyDevAccess(result as CurrentUserRecord | null) as CurrentUserRecord | null;
}

export async function createUser(
  email: string,
  passwordHash: string | null,
  legalAcceptance?: { acceptedAt: Date }
) {
  return withFallback<any>(
    async () =>
      dbClient.user.create({
        data: {
          email,
          passwordHash,
          legalAcceptanceState: legalAcceptance ? "accepted" : "pending",
          termsAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
          privacyAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
          legalVersion: legalAcceptance ? LEGAL_ACCEPTANCE_VERSION : null,
          trialActive: true,
          trialStartedAt: new Date().toISOString()
        }
      } as any),
    async () => {
      assertProductionPersistentFallback("Creating user");

      if (hasSupabaseRestAccess()) {
        const existing = await getSupabaseUserByEmail(email);
        if (existing) {
          return { id: existing.id, email: existing.email };
        }

        const created = await createSupabaseUser(email, passwordHash, legalAcceptance);
        if (!created) {
          throw new Error("Failed to create user via Supabase REST");
        }

        return { id: created.id, email: created.email };
      }

      return updateStore((store) => {
        const normalizedEmail = email.toLowerCase();
        const existing = store.users.find((entry) => entry.email.toLowerCase() === normalizedEmail);
        if (existing) return { id: existing.id, email: existing.email };

        const now = new Date().toISOString();
        const user: StoreUser = {
          id: randomUUID(),
          email: normalizedEmail,
          passwordHash,
          currentPlanId: null,
          subscriptionStatus: null,
          subscriptionExpiresAt: null,
          legalAcceptanceState: legalAcceptance ? "accepted" : "pending",
          termsAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
          privacyAcceptedAt: legalAcceptance?.acceptedAt.toISOString() ?? null,
          legalVersion: legalAcceptance ? LEGAL_ACCEPTANCE_VERSION : null,
          trialActive: true,
          trialStartedAt: now,
          promoCodeUsed: null,
          promoCodeUsedAt: null,
          createdAt: now
        };

        store.users.push(user);
        return { id: user.id, email: user.email };
      });
    }
  );
}

export async function acceptLatestLegalPolicies(userId: string) {
  const acceptedAt = new Date().toISOString();

  return withFallback<any>(
    async () =>
      dbClient.user.update({
        where: { id: userId },
        data: {
          legalAcceptanceState: "accepted",
          termsAcceptedAt: acceptedAt,
          privacyAcceptedAt: acceptedAt,
          legalVersion: LEGAL_ACCEPTANCE_VERSION
        }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("User", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${userId}` }).toString(),
          body: {
            legalAcceptanceState: "accepted",
            termsAcceptedAt: acceptedAt,
            privacyAcceptedAt: acceptedAt,
            legalVersion: LEGAL_ACCEPTANCE_VERSION
          }
        });
        return;
      }

      await updateStore((store) => {
        const user = store.users.find((entry) => entry.id === userId);
        if (!user) {
          throw new Error("User not found");
        }

        user.legalAcceptanceState = "accepted";
        user.termsAcceptedAt = acceptedAt;
        user.privacyAcceptedAt = acceptedAt;
        user.legalVersion = LEGAL_ACCEPTANCE_VERSION;
      });
    }
  );
}

export async function userExists(email: string) {
  return withFallback(
    async () => Boolean(await dbClient.user.findUnique({ where: { email }, select: { id: true } })),
    async () => {
      assertProductionPersistentFallback("Checking existing user");

      if (hasSupabaseRestAccess()) {
        return Boolean(await getSupabaseUserByEmail(email));
      }
      const store = await loadStore();
      return store.users.some((entry) => entry.email.toLowerCase() === email.toLowerCase());
    }
  );
}

export async function ensureDefaultTemplates(userId: string) {
  return withFallback(
    async () => {
      const existing = await dbClient.template.findFirst({ where: { userId } });
      if (existing) return;

      await dbClient.template.createMany({
        data: OUTFLO_PLAYBOOKS.map((template) => ({
          userId,
          name: template.name,
          subject: template.subject,
          message: template.message,
          isDefault: true
        }))
      });
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        await ensureSupabaseDefaultTemplates(userId);
        return;
      }

      await updateStore((store) => {
        const existing = store.templates.some((template) => template.userId === userId);
        if (existing) return;

        const now = new Date().toISOString();
        for (const template of OUTFLO_PLAYBOOKS) {
          store.templates.push({
            id: randomUUID(),
            userId,
            name: template.name,
            subject: template.subject,
            message: template.message,
            isDefault: true,
            createdAt: now,
            updatedAt: now
          });
        }
      });
    }
  );
}

export async function countCampaignsForUser(userId: string) {
  return withFallback(
    async () => dbClient.campaign.count({ where: { userId } }),
    async () => {
      const store = await loadStore();
      return store.campaigns.filter((campaign) => campaign.userId === userId).length;
    }
  );
}

export async function countActiveCampaignsForUser(userId: string) {
  return withFallback(
    async () => {
      const result = await dbClient.$queryRaw`
        SELECT COUNT(*) as count
        FROM "Campaign"
        WHERE "userId" = ${userId}
        AND status IN ('DRAFT', 'RUNNING', 'SCHEDULED')
      `;
      const rows = Array.isArray(result)
        ? (result as Array<{ count: string }>)
        : ((result as { rows?: Array<{ count: string }> })?.rows ?? []);
      return parseInt(rows[0]?.count || "0", 10);
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        const campaigns = await getSupabaseCampaignsByUserId(userId);
        return campaigns.filter((campaign) => ["DRAFT", "RUNNING", "SCHEDULED"].includes(campaign.status)).length;
      }

      const store = await loadStore();
      return store.campaigns.filter(
        (campaign) =>
          campaign.userId === userId && ["DRAFT", "RUNNING", "SCHEDULED"].includes(campaign.status)
      ).length;
    }
  );
}

export async function countSentEmailLogsForUser(userId: string, createdAfter: Date) {
  return withFallback(
    async () => {
      try {
        const result = await dbClient.$queryRaw`
          SELECT COUNT(*) as count
          FROM "UsageEvent"
          WHERE "userId" = ${userId}
          AND "eventType" = 'EMAIL_SENT'
          AND "createdAt" >= ${createdAfter}
        `;
        const rows = Array.isArray(result) ? (result as Array<{ count: string }>) : [];
        return parseInt(rows[0]?.count || "0", 10);
      } catch {
        return dbClient.emailLog.count({
          where: {
            userId,
            status: "SENT",
            createdAt: { gte: createdAfter }
          }
        });
      }
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        return countSupabaseSentEmailLogsForUser(userId, createdAfter);
      }

      const store = await loadStore();
      const usageEvents = store.usageEvents.filter(
        (event) => event.userId === userId && event.eventType === "EMAIL_SENT" && new Date(event.createdAt) >= createdAfter
      );
      if (usageEvents.length > 0) {
        return usageEvents.length;
      }

      return store.emailLogs.filter((log) => log.userId === userId && log.status === "SENT" && new Date(log.createdAt) >= createdAfter).length;
    }
  );
}

function createCampaignInLocalStore(userId: string, input: CampaignInput) {
  return updateStore((store) => {
    const now = new Date().toISOString();
    const campaign = {
      id: randomUUID(),
      userId,
      name: input.name,
      subject: input.subject,
      message: input.message,
      status: "DRAFT",
      scheduledAt: input.scheduledAt ? input.scheduledAt.toISOString() : null,
      createdAt: now,
      updatedAt: now
    } satisfies StoreCampaign;

    store.campaigns.push(campaign);

    for (const recipient of input.recipients) {
      store.recipients.push({
        id: randomUUID(),
        campaignId: campaign.id,
        email: recipient.email,
        name: recipient.name,
        company: recipient.company,
        status: "PENDING",
        createdAt: now
      });
    }

    for (const followUp of input.followUps) {
      store.followUps.push({
        id: randomUUID(),
        campaignId: campaign.id,
        step: followUp.step,
        delayDays: followUp.delayDays,
        subject: followUp.subject,
        message: followUp.message
      });
    }

    return {
      id: campaign.id,
      userId: campaign.userId,
      name: campaign.name,
      subject: campaign.subject,
      message: campaign.message,
      status: "DRAFT" as CampaignStatus,
      scheduledAt: campaign.scheduledAt ? new Date(campaign.scheduledAt) : null,
      createdAt: new Date(campaign.createdAt),
      updatedAt: new Date(campaign.updatedAt)
    };
  });
}

export async function createCampaignForUser(userId: string, input: CampaignInput) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return createCampaignInLocalStore(userId, input);
  }

  try {
    return await dbClient.campaign.create({
      data: {
        userId,
        name: input.name,
        subject: input.subject,
        message: input.message,
        status: "DRAFT",
        scheduledAt: input.scheduledAt,
        recipients: {
          create: input.recipients.map((recipient) => ({
            email: recipient.email,
            name: recipient.name,
            company: recipient.company
          }))
        },
        followUps: {
          create: input.followUps.map((followUp) => ({
            step: followUp.step,
            delayDays: followUp.delayDays,
            subject: followUp.subject,
            message: followUp.message
          }))
        }
      }
    });
  } catch (error) {
    console.error("Primary DB createCampaignForUser failed:", error instanceof Error ? error.message : error);
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    try {
      const campaignId = randomUUID();
      const now = new Date().toISOString();

      // Create campaign row
      await supabaseRestRequest("Campaign", {
        method: "POST",
        prefer: "return=representation",
        body: {
          id: campaignId,
          userId,
          name: input.name,
          subject: input.subject,
          message: input.message,
          status: "DRAFT",
          scheduledAt: input.scheduledAt ? input.scheduledAt.toISOString() : null,
          createdAt: now,
          updatedAt: now
        }
      });

      // Insert recipients in batch
      if (input.recipients.length > 0) {
        await supabaseRestRequest("Recipient", {
          method: "POST",
          body: input.recipients.map((r) => ({ id: randomUUID(), campaignId, email: r.email, name: r.name, company: r.company, status: "PENDING", createdAt: now }))
        });
      }

      // Insert followUps in batch
      if (input.followUps.length > 0) {
        await supabaseRestRequest("FollowUp", {
          method: "POST",
          body: input.followUps.map((f) => ({ id: randomUUID(), campaignId, step: f.step, delayDays: f.delayDays, subject: f.subject, message: f.message }))
        });
      }

      return {
        id: campaignId,
        userId,
        name: input.name,
        subject: input.subject,
        message: input.message,
        status: "DRAFT" as CampaignStatus,
        scheduledAt: input.scheduledAt,
        createdAt: new Date(now),
        updatedAt: new Date(now)
      };
    } catch (err) {
      console.error("Supabase REST createCampaignForUser failed:", err instanceof Error ? err.message : err);
    }
  }

  // Final fallback to local store
  return createCampaignInLocalStore(userId, input);
}

export async function createPaymentSessionForUser(input: {
  userId: string;
  razorpayOrderId: string;
  planId: string | null;
  amount: number;
  currency: string;
  expiresAt: Date;
}) {
  return withFallback(
    async () => {
      const session = await dbClient.paymentSession.create({
        data: {
          userId: input.userId,
          razorpayOrderId: input.razorpayOrderId,
          planId: input.planId,
          amount: input.amount,
          currency: input.currency,
          expiresAt: input.expiresAt
        }
      });

      return session;
    },
    async () => {
      assertProductionPersistentFallback("Creating payment session");

      return updateStore((store) => {
        const now = new Date().toISOString();
        const session = {
          id: randomUUID(),
          userId: input.userId,
          razorpayOrderId: input.razorpayOrderId,
          planId: input.planId,
          amount: input.amount,
          currency: input.currency,
          status: "PENDING",
          expiresAt: input.expiresAt.toISOString(),
          createdAt: now,
          updatedAt: now
        } satisfies StorePaymentSession;

        store.paymentSessions.push(session);
        return {
          id: session.id,
          userId: session.userId,
          razorpayOrderId: session.razorpayOrderId,
          planId: session.planId,
          amount: session.amount,
          currency: session.currency,
          status: "PENDING" as PaymentStatus,
          expiresAt: new Date(session.expiresAt),
          createdAt: new Date(session.createdAt),
          updatedAt: new Date(session.updatedAt || session.createdAt)
        };
      });
    }
  );
}

export async function getPaymentSessionByOrderId(razorpayOrderId: string) {
  return withFallback(
    async () => {
      const session = await dbClient.paymentSession.findUnique({
        where: { razorpayOrderId }
      });

      if (!session) {
        return null;
      }

      return session;
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        const session = await getSupabasePaymentSessionByOrderId(razorpayOrderId);
        if (session) {
          return {
            ...session,
            expiresAt: new Date(session.expiresAt),
            createdAt: new Date(session.createdAt),
            updatedAt: new Date(session.updatedAt || session.createdAt)
          };
        }
      }

      assertProductionPersistentFallback("Loading payment session");

      const store = await loadStore();
      const session = store.paymentSessions.find((entry) => entry.razorpayOrderId === razorpayOrderId);
      if (!session) {
        return null;
      }

      return {
        ...session,
        expiresAt: new Date(session.expiresAt),
        createdAt: new Date(session.createdAt),
        updatedAt: new Date(session.updatedAt || session.createdAt)
      };
    }
  );
}

export async function getPaymentRecordByRazorpayPaymentId(razorpayPaymentId: string) {
  return withFallback<any>(
    async () => {
      const payment = await dbClient.payment.findFirst({
        where: { razorpayPaymentId }
      });

      if (!payment) {
        return null;
      }

      return payment;
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        const rows = await supabaseRestRequest<StorePayment[]>("Payment", {
          query: new URLSearchParams({
            select: "id,userId,razorpayOrderId,razorpayPaymentId,razorpaySignature,planId,amount,currency,status,method,notes,error,createdAt,updatedAt",
            razorpayPaymentId: `eq.${razorpayPaymentId}`,
            limit: "1"
          }).toString()
        });

        const payment = rows[0];
        if (!payment) {
          return null;
        }

        return {
          ...payment,
          createdAt: new Date(payment.createdAt),
          updatedAt: new Date(payment.updatedAt)
        };
      }

      assertProductionPersistentFallback("Loading payment record");

      const store = await loadStore();
      const payment = store.payments.find((entry) => entry.razorpayPaymentId === razorpayPaymentId);
      if (!payment) {
        return null;
      }

      return {
        ...payment,
        createdAt: new Date(payment.createdAt),
        updatedAt: new Date(payment.updatedAt)
      };
    }
  );
}

export async function updatePaymentSessionStatus(sessionId: string, status: string) {
  return withFallback<any>(
    async () =>
      dbClient.paymentSession.update({
        where: { id: sessionId },
        data: { status }
      }),
    async () => {
      const now = new Date().toISOString();

      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("PaymentSession", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${sessionId}` }).toString(),
          body: { status }
        });
        return;
      }

      assertProductionPersistentFallback("Updating payment session");

      await updateStore((store) => {
        const session = store.paymentSessions.find((entry) => entry.id === sessionId);
        if (!session) {
          throw new Error("Payment session not found");
        }
        session.status = status;
        session.updatedAt = now;
      });
    }
  );
}

export async function updatePaymentSessionStatusByOrderId(razorpayOrderId: string, status: string) {
  return withFallback<any>(
    async () => {
      const session = await dbClient.paymentSession.findUnique({
        where: { razorpayOrderId }
      });
      if (!session) {
        return null;
      }

      return dbClient.paymentSession.update({
        where: { id: session.id },
        data: { status }
      });
    },
    async () => {
      const now = new Date().toISOString();

      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("PaymentSession", {
          method: "PATCH",
          query: new URLSearchParams({ razorpayOrderId: `eq.${razorpayOrderId}` }).toString(),
          body: { status }
        });
        return;
      }

      assertProductionPersistentFallback("Updating payment session");

      await updateStore((store) => {
        const session = store.paymentSessions.find((entry) => entry.razorpayOrderId === razorpayOrderId);
        if (!session) {
          return;
        }
        session.status = status;
        session.updatedAt = now;
      });
    }
  );
}

export async function upsertPaymentRecord(input: {
  userId: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  razorpaySignature?: string | null;
  planId?: string | null;
  amount: number;
  currency: string;
  status: string;
  method?: string | null;
  notes?: string | null;
  error?: string | null;
}) {
  return withFallback<any>(
    async () => {
      if (input.razorpayPaymentId) {
        const existing = await dbClient.payment.findFirst({
          where: { razorpayPaymentId: input.razorpayPaymentId }
        });

        if (existing) {
          const updated = await dbClient.payment.upsert({
            where: { id: existing.id, razorpayPaymentId: input.razorpayPaymentId } as any,
            create: {
              userId: input.userId,
              razorpayOrderId: input.razorpayOrderId,
              razorpayPaymentId: input.razorpayPaymentId,
              razorpaySignature: input.razorpaySignature ?? null,
              planId: input.planId ?? null,
              amount: input.amount,
              currency: input.currency,
              status: input.status,
              method: input.method ?? null,
              notes: input.notes ?? null,
              error: input.error ?? null
            } as any,
            update: {
              userId: input.userId,
              razorpayOrderId: input.razorpayOrderId,
              razorpaySignature: input.razorpaySignature ?? null,
              planId: input.planId ?? null,
              amount: input.amount,
              currency: input.currency,
              status: input.status,
              method: input.method ?? null,
              notes: input.notes ?? null,
              error: input.error ?? null
            } as any
          });
          return updated;
        }
      }

      return dbClient.payment.create({
        data: {
          userId: input.userId,
          razorpayOrderId: input.razorpayOrderId,
          razorpayPaymentId: input.razorpayPaymentId,
          razorpaySignature: input.razorpaySignature ?? null,
          planId: input.planId ?? null,
          amount: input.amount,
          currency: input.currency,
          status: input.status,
          method: input.method ?? null,
          notes: input.notes ?? null,
          error: input.error ?? null
        } as any
      });
    },
    async () => {
      const now = new Date().toISOString();

      if (hasSupabaseRestAccess()) {
        const existing = input.razorpayPaymentId
          ? await supabaseRestRequest<StorePayment[]>("Payment", {
              query: new URLSearchParams({
                select: "id",
                razorpayPaymentId: `eq.${input.razorpayPaymentId}`,
                limit: "1"
              }).toString()
            })
          : [];

        if (existing.length > 0) {
          await supabaseRestRequest("Payment", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${existing[0]?.id}` }).toString(),
            body: {
              userId: input.userId,
              razorpayOrderId: input.razorpayOrderId,
              razorpayPaymentId: input.razorpayPaymentId,
              razorpaySignature: input.razorpaySignature ?? null,
              planId: input.planId ?? null,
              amount: input.amount,
              currency: input.currency,
              status: input.status,
              method: input.method ?? null,
              notes: input.notes ?? null,
              error: input.error ?? null,
              updatedAt: now
            }
          });

          return {
            id: existing[0]?.id as string,
            userId: input.userId,
            razorpayOrderId: input.razorpayOrderId,
            razorpayPaymentId: input.razorpayPaymentId,
            planId: input.planId ?? null,
            amount: input.amount,
            currency: input.currency,
            status: input.status,
            method: input.method ?? null,
            error: input.error ?? null,
            createdAt: new Date(now),
            updatedAt: new Date(now)
          };
        }

        const paymentId = randomUUID();
        await supabaseRestRequest("Payment", {
          method: "POST",
          body: {
            id: paymentId,
            userId: input.userId,
            razorpayOrderId: input.razorpayOrderId,
            razorpayPaymentId: input.razorpayPaymentId,
            razorpaySignature: input.razorpaySignature ?? null,
            planId: input.planId ?? null,
            amount: input.amount,
            currency: input.currency,
            status: input.status,
            method: input.method ?? null,
            notes: input.notes ?? null,
            error: input.error ?? null,
            createdAt: now,
            updatedAt: now
          }
        });

        return {
          id: paymentId,
          userId: input.userId,
          razorpayOrderId: input.razorpayOrderId,
          razorpayPaymentId: input.razorpayPaymentId,
          planId: input.planId ?? null,
          amount: input.amount,
          currency: input.currency,
          status: input.status,
          method: input.method ?? null,
          error: input.error ?? null,
          createdAt: new Date(now),
          updatedAt: new Date(now)
        };
      }

      assertProductionPersistentFallback("Persisting payment record");

      return updateStore((store) => {
        const existing = input.razorpayPaymentId
          ? store.payments.find((entry) => entry.razorpayPaymentId === input.razorpayPaymentId)
          : undefined;

        if (existing) {
          existing.userId = input.userId;
          existing.razorpayOrderId = input.razorpayOrderId;
          existing.razorpayPaymentId = input.razorpayPaymentId;
          existing.planId = input.planId ?? null;
          existing.razorpaySignature = input.razorpaySignature ?? null;
          existing.amount = input.amount;
          existing.currency = input.currency;
          existing.status = input.status;
          existing.method = input.method ?? null;
          existing.notes = input.notes ?? null;
          existing.error = input.error ?? null;
          existing.updatedAt = now;

          return {
            ...existing,
            createdAt: new Date(existing.createdAt),
            updatedAt: new Date(existing.updatedAt)
          };
        }

        const payment: StorePayment = {
          id: randomUUID(),
          userId: input.userId,
          razorpayOrderId: input.razorpayOrderId,
          razorpayPaymentId: input.razorpayPaymentId,
          planId: input.planId ?? null,
          razorpaySignature: input.razorpaySignature ?? null,
          amount: input.amount,
          currency: input.currency,
          status: input.status,
          method: input.method ?? null,
          notes: input.notes ?? null,
          error: input.error ?? null,
          createdAt: now,
          updatedAt: now
        };

        store.payments.push(payment);
        return {
          ...payment,
          createdAt: new Date(payment.createdAt),
          updatedAt: new Date(payment.updatedAt)
        };
      });
    }
  );
}

export async function activateUserSubscription(userId: string, planId: string | null, subscriptionExpiresAt: Date) {
  return withFallback<any>(
    async () =>
      dbClient.user.update({
        where: { id: userId },
        data: {
          currentPlanId: planId,
          subscriptionStatus: "ACTIVE",
          subscriptionExpiresAt,
          trialActive: false
        }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("User", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${userId}` }).toString(),
          body: {
            currentPlanId: planId,
            subscriptionStatus: "ACTIVE",
            subscriptionExpiresAt: subscriptionExpiresAt.toISOString(),
            trialActive: false
          }
        });

        const user = await getSupabaseUserById(userId);
        if (!user) {
          throw new Error("User not found");
        }

        return {
          id: user.id,
          email: user.email,
          currentPlanId: planId,
          subscriptionStatus: "ACTIVE",
          subscriptionExpiresAt
        };
      }

      assertProductionPersistentFallback("Activating subscription");

      return updateStore((store) => {
        const user = store.users.find((entry) => entry.id === userId);
        if (!user) {
          throw new Error("User not found");
        }

        user.currentPlanId = planId;
        user.subscriptionStatus = "ACTIVE";
        user.subscriptionExpiresAt = subscriptionExpiresAt.toISOString();
        user.trialActive = false;

        return {
          id: user.id,
          email: user.email,
          currentPlanId: user.currentPlanId,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: new Date(user.subscriptionExpiresAt)
        };
      });
    }
  );
}

async function listPlanPaymentsForEntitlement(userId: string) {
  return withFallback<any>(
    async () =>
      dbClient.payment.findMany({
        where: { userId, planId: { not: null } },
        orderBy: { createdAt: "asc" },
        select: {
          planId: true,
          amount: true,
          status: true,
          createdAt: true
        }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        const rows = await supabaseRestRequest<StorePayment[]>("Payment", {
          query: new URLSearchParams({
            select: "planId,amount,status,createdAt",
            userId: `eq.${userId}`,
            order: "createdAt.asc"
          }).toString()
        });

        return rows.map((payment) => ({
          planId: payment.planId ?? null,
          amount: payment.amount,
          status: payment.status,
          createdAt: new Date(payment.createdAt)
        }));
      }

      assertProductionPersistentFallback("Loading plan payments for entitlement");

      const store = await loadStore();
      return store.payments
        .filter((payment) => payment.userId === userId && payment.planId)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map((payment) => ({
          planId: payment.planId ?? null,
          amount: payment.amount,
          status: payment.status,
          createdAt: new Date(payment.createdAt)
        }));
    }
  );
}

export async function recomputeUserSubscriptionEntitlement(userId: string) {
  const payments = await listPlanPaymentsForEntitlement(userId);
  const entitlement = deriveSubscriptionEntitlement(payments);

  return withFallback<any>(
    async () =>
      dbClient.user.update({
        where: { id: userId },
        data: {
          currentPlanId: entitlement.currentPlanId,
          subscriptionStatus: entitlement.subscriptionStatus,
          subscriptionExpiresAt: entitlement.subscriptionExpiresAt
        }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        await supabaseRestRequest("User", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${userId}` }).toString(),
          body: {
            currentPlanId: entitlement.currentPlanId,
            subscriptionStatus: entitlement.subscriptionStatus,
            subscriptionExpiresAt: entitlement.subscriptionExpiresAt
              ? entitlement.subscriptionExpiresAt.toISOString()
              : null
          }
        });

        const user = await getSupabaseUserById(userId);
        if (!user) {
          throw new Error("User not found");
        }

        return {
          id: user.id,
          email: user.email,
          currentPlanId: entitlement.currentPlanId,
          subscriptionStatus: entitlement.subscriptionStatus,
          subscriptionExpiresAt: entitlement.subscriptionExpiresAt
        };
      }

      assertProductionPersistentFallback("Recomputing subscription entitlement");

      return updateStore((store) => {
        const user = store.users.find((entry) => entry.id === userId);
        if (!user) {
          throw new Error("User not found");
        }

        user.currentPlanId = entitlement.currentPlanId;
        user.subscriptionStatus = entitlement.subscriptionStatus;
        user.subscriptionExpiresAt = entitlement.subscriptionExpiresAt
          ? entitlement.subscriptionExpiresAt.toISOString()
          : null;

        return {
          id: user.id,
          email: user.email,
          currentPlanId: user.currentPlanId,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt
            ? new Date(user.subscriptionExpiresAt)
            : null
        };
      });
    }
  );
}

export async function updatePaymentStatusByRazorpayPaymentId(input: {
  razorpayPaymentId: string;
  status: PaymentStatus;
  error?: string | null;
}) {
  const payment = await getPaymentRecordByRazorpayPaymentId(input.razorpayPaymentId);
  if (!payment) {
    return null;
  }

  const updatedPayment = await upsertPaymentRecord({
    userId: payment.userId,
    razorpayOrderId: payment.razorpayOrderId,
    razorpayPaymentId: payment.razorpayPaymentId,
    razorpaySignature: payment.razorpaySignature ?? null,
    planId: payment.planId ?? null,
    amount: payment.amount,
    currency: payment.currency,
    status: input.status,
    method: payment.method ?? null,
    notes: payment.notes ?? null,
    error: input.error ?? null
  });

  if (payment.razorpayOrderId) {
    await updatePaymentSessionStatusByOrderId(payment.razorpayOrderId, input.status);
  }

  const user = payment.planId
    ? await recomputeUserSubscriptionEntitlement(payment.userId)
    : await getUserById(payment.userId);

  return { payment: updatedPayment, user };
}

type FinalizedPaymentResult = {
  payment: {
    id: string;
    amount: number;
    currency: string;
    status: string;
    method: string | null;
  };
  user: CurrentUserRecord | null;
  session: {
    id: string;
    userId: string;
    planId: string | null;
    amount: number;
    currency: string;
    status: string;
  };
  alreadyProcessed: boolean;
};

const globalPaymentState = globalThis as typeof globalThis & {
  __pacereachPaymentFinalizeLocks?: Map<string, Promise<FinalizedPaymentResult | null>>;
};

const paymentFinalizeLocks =
  globalPaymentState.__pacereachPaymentFinalizeLocks ?? new Map<string, Promise<FinalizedPaymentResult | null>>();
globalPaymentState.__pacereachPaymentFinalizeLocks = paymentFinalizeLocks;

function normalizePaymentUserRow(
  row:
    | {
        id: string;
        email: string;
        currentPlanId: string | null;
        subscriptionStatus: string | null;
        subscriptionExpiresAt: string | Date | null;
      }
    | undefined
): CurrentUserRecord | null {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    currentPlanId: row.currentPlanId,
    subscriptionStatus: row.subscriptionStatus,
    subscriptionExpiresAt: row.subscriptionExpiresAt ? new Date(row.subscriptionExpiresAt) : null,
    legalAcceptanceState: null,
    legalVersion: null,
    termsAcceptedAt: null,
    privacyAcceptedAt: null,
    trialActive: false
  };
}

async function finalizeCapturedPaymentPrimary(input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string | null;
  amount: number;
  currency: string;
  method?: string | null;
  notes?: string | null;
}) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [input.razorpayOrderId]);

    const sessionResult = await client.query(
      'SELECT id, "userId", "planId", amount, currency, status FROM "PaymentSession" WHERE "razorpayOrderId" = $1 LIMIT 1',
      [input.razorpayOrderId]
    );
    const session = sessionResult.rows[0] as
      | {
          id: string;
          userId: string;
          planId: string | null;
          amount: number;
          currency: string;
          status: string;
        }
      | undefined;

    if (!session) {
      await client.query("COMMIT");
      return null;
    }

    const existingPaymentResult = await client.query(
      'SELECT id, amount, currency, status, method FROM "Payment" WHERE "razorpayPaymentId" = $1 LIMIT 1',
      [input.razorpayPaymentId]
    );
    const existingPayment = existingPaymentResult.rows[0] as
      | {
          id: string;
          amount: number;
          currency: string;
          status: string;
          method: string | null;
        }
      | undefined;

    const alreadyProcessed = existingPayment?.status === "CAPTURED" || session.status === "CAPTURED";
    const now = new Date();

    const persistedPayment =
      existingPayment
        ? (
            await client.query(
              'UPDATE "Payment" SET "userId" = $1, "razorpayOrderId" = $2, "razorpayPaymentId" = $3, "razorpaySignature" = $4, "planId" = $5, amount = $6, currency = $7, status = $8, method = $9, notes = $10, error = NULL, "updatedAt" = $11 WHERE id = $12 RETURNING id, amount, currency, status, method',
              [
                session.userId,
                input.razorpayOrderId,
                input.razorpayPaymentId,
                input.razorpaySignature ?? null,
                session.planId,
                session.amount,
                session.currency,
                "CAPTURED",
                input.method ?? null,
                input.notes ?? null,
                now.toISOString(),
                existingPayment.id
              ]
            )
          ).rows[0]
        : (
            await client.query(
              'INSERT INTO "Payment" (id, "userId", "razorpayOrderId", "razorpayPaymentId", "razorpaySignature", "planId", amount, currency, status, method, notes, error, "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id, amount, currency, status, method',
              [
                randomUUID(),
                session.userId,
                input.razorpayOrderId,
                input.razorpayPaymentId,
                input.razorpaySignature ?? null,
                session.planId,
                session.amount,
                session.currency,
                "CAPTURED",
                input.method ?? null,
                input.notes ?? null,
                null,
                now.toISOString(),
                now.toISOString()
              ]
            )
          ).rows[0];

    if (session.status !== "CAPTURED") {
      await client.query(
        'UPDATE "PaymentSession" SET status = $1, "updatedAt" = $2 WHERE id = $3',
        ["CAPTURED", now.toISOString(), session.id]
      );
    }

    const userResult = await client.query(
      'SELECT id, email, "currentPlanId", "subscriptionStatus", "subscriptionExpiresAt" FROM "User" WHERE id = $1 LIMIT 1',
      [session.userId]
    );
    let user = normalizePaymentUserRow(userResult.rows[0]);

    if (!alreadyProcessed && user && session.planId && isPlanPurchasable(session.planId)) {
      const subscriptionBaseDate = getSubscriptionActivationBaseDate(user.subscriptionExpiresAt);
      const subscriptionExpiresAt = getSubscriptionExpiryDate(
        getPlanById(session.planId)!,
        session.amount,
        subscriptionBaseDate
      );

      const updatedUserResult = await client.query(
        'UPDATE "User" SET "currentPlanId" = $1, "subscriptionStatus" = $2, "subscriptionExpiresAt" = $3 WHERE id = $4 RETURNING id, email, "currentPlanId", "subscriptionStatus", "subscriptionExpiresAt"',
        [session.planId, "ACTIVE", subscriptionExpiresAt.toISOString(), session.userId]
      );
      user = normalizePaymentUserRow(updatedUserResult.rows[0]);
    }

    await client.query("COMMIT");

    return {
      payment: {
        id: persistedPayment.id,
        amount: persistedPayment.amount,
        currency: persistedPayment.currency,
        status: persistedPayment.status,
        method: persistedPayment.method ?? null
      },
      user,
      session,
      alreadyProcessed
    } satisfies FinalizedPaymentResult;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function finalizeCapturedPaymentFallback(input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string | null;
  amount: number;
  currency: string;
  method?: string | null;
  notes?: string | null;
}) {
  const inFlight = paymentFinalizeLocks.get(input.razorpayOrderId);
  if (inFlight) {
    return inFlight;
  }

  const task = (async () => {
    const session = await getPaymentSessionByOrderId(input.razorpayOrderId);
    if (!session) {
      return null;
    }

    const existingPayment = await getPaymentRecordByRazorpayPaymentId(input.razorpayPaymentId);
    const alreadyProcessed =
      existingPayment?.status === "CAPTURED" || session.status === "CAPTURED";

    const payment = await upsertPaymentRecord({
      userId: session.userId,
      razorpayOrderId: input.razorpayOrderId,
      razorpayPaymentId: input.razorpayPaymentId,
      razorpaySignature: input.razorpaySignature ?? null,
      planId: session.planId ?? null,
      amount: session.amount,
      currency: session.currency,
      status: "CAPTURED",
      method: input.method ?? null,
      notes: input.notes ?? null
    });

    if (!payment) {
      return null;
    }

    await updatePaymentSessionStatus(session.id, "CAPTURED");

    let user = await getUserById(session.userId);
    if (!alreadyProcessed && user && session.planId && isPlanPurchasable(session.planId)) {
      const subscriptionBaseDate = getSubscriptionActivationBaseDate(user.subscriptionExpiresAt);
      const subscriptionExpiresAt = getSubscriptionExpiryDate(
        getPlanById(session.planId)!,
        session.amount,
        subscriptionBaseDate
      );
      user = await activateUserSubscription(session.userId, session.planId, subscriptionExpiresAt) as any;
    }

    return {
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        method: payment.method
      },
      user,
      session: {
        id: session.id,
        userId: session.userId,
        planId: session.planId,
        amount: session.amount,
        currency: session.currency,
        status: "CAPTURED"
      },
      alreadyProcessed
    } satisfies FinalizedPaymentResult;
  })();

  paymentFinalizeLocks.set(input.razorpayOrderId, task);

  try {
    return await task;
  } finally {
    paymentFinalizeLocks.delete(input.razorpayOrderId);
  }
}

export async function finalizeCapturedPayment(input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string | null;
  amount: number;
  currency: string;
  method?: string | null;
  notes?: string | null;
}) {
  try {
    if (USE_PRIMARY_DB) {
      return await finalizeCapturedPaymentPrimary(input);
    }
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }

    console.error(
      "Primary DB finalizeCapturedPayment failed, using fallback store:",
      error instanceof Error ? error.message : error
    );
  }

  return finalizeCapturedPaymentFallback(input);
}

export async function getLatestCapturedPaymentForUser(userId: string) {
  return withFallback<any>(
    async () =>
      dbClient.payment.findFirst({
        where: { userId, status: "CAPTURED", planId: { not: null } },
        orderBy: { createdAt: "desc" }
      }),
    async () => {
      if (hasSupabaseRestAccess()) {
        const payment = await getSupabaseLatestCapturedPaymentForUser(userId);
        if (payment) {
          return {
            ...payment,
            createdAt: new Date(payment.createdAt),
            updatedAt: new Date(payment.updatedAt)
          };
        }
      }

      assertProductionPersistentFallback("Loading latest captured payment");

      const store = await loadStore();
      const payment = store.payments
        .filter((entry) => entry.userId === userId && entry.status === "CAPTURED" && entry.planId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];

      if (!payment) {
        return null;
      }

      return {
        ...payment,
        createdAt: new Date(payment.createdAt),
        updatedAt: new Date(payment.updatedAt)
      };
    }
  );
}

export async function getSmtpAccountByUserId(userId: string) {
  const accounts = await listSmtpAccountsByUserId(userId);
  return accounts[0] ?? null;
}

export async function listSmtpAccountsByUserId(userId: string) {
  return withFallback(
    async () => {
      const records = await dbClient.smtpAccount.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" }
      });

      return records.map((record: any) => ({
        id: record.id,
        userId: record.userId,
        host: record.host,
        port: record.port,
        username: record.username,
        encryptedPassword: record.encryptedPassword,
        fromEmail: record.fromEmail,
        secure: record.secure,
        createdAt: record.createdAt ? new Date(record.createdAt) : undefined,
        updatedAt: record.updatedAt ? new Date(record.updatedAt) : undefined
      })) as SmtpAccountRecord[];
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        try {
          return await getSupabaseSmtpAccountsByUserId(userId);
        } catch (error) {
          console.error("Supabase REST listSmtpAccountsByUserId failed:", error instanceof Error ? error.message : error);
        }
      }

      const store = await loadStore();
      return store.smtpAccounts
        .filter((entry) => entry.userId === userId)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map((record) => ({
          id: record.id,
          userId: record.userId,
          host: record.host,
          port: record.port,
          username: record.username,
          encryptedPassword: record.encryptedPassword,
          fromEmail: record.fromEmail,
          secure: record.secure,
          createdAt: new Date(record.createdAt),
          updatedAt: new Date(record.updatedAt)
        }));
    }
  );
}

export async function upsertSmtpAccount(userId: string, input: SmtpAccountRecord) {
  try {
    if (input.id) {
      const existing = await dbClient.smtpAccount.findUnique({ where: { id: input.id } });
      if (!existing || existing.userId !== userId) {
        throw new Error("SMTP inbox not found");
      }
      await dbClient.smtpAccount.upsert({
        where: { id: input.id },
        update: {
          host: input.host,
          port: input.port,
          username: input.username,
          encryptedPassword: input.encryptedPassword,
          fromEmail: input.fromEmail,
          secure: input.secure,
          updatedAt: new Date()
        } as any,
        create: {
          id: input.id,
          userId,
          host: input.host,
          port: input.port,
          username: input.username,
          encryptedPassword: input.encryptedPassword,
          fromEmail: input.fromEmail,
          secure: input.secure,
          createdAt: new Date(),
          updatedAt: new Date()
        } as any
      });
      return;
    }

    await dbClient.smtpAccount.upsert({
      where: { userId, fromEmail: input.fromEmail },
      update: {
        ...input,
        userId,
        updatedAt: new Date()
      } as any,
      create: {
        id: randomUUID(),
        ...input,
        userId,
        createdAt: new Date(),
        updatedAt: new Date()
      } as any
    });
    return;
  } catch (error) {
    if (error instanceof Error && error.message === "SMTP inbox not found") {
      throw error;
    }
    console.error("Primary DB upsertSmtpAccount failed:", error instanceof Error ? error.message : error);
    // Fall through to attempt Supabase REST fallback (works in production)
  }

  // Supabase REST fallback: try to update existing record or create new one.
  if (hasSupabaseRestAccess()) {
    try {
      const now = new Date().toISOString();
      const existing = input.id
        ? await supabaseRestRequest<StoreSmtpAccount[]>("SmtpAccount", {
            query: new URLSearchParams({
              select: "id,userId",
              id: `eq.${input.id}`,
              userId: `eq.${userId}`
            }).toString()
          })
        : await supabaseRestRequest<StoreSmtpAccount[]>("SmtpAccount", {
            query: new URLSearchParams({
              select: "id,userId",
              userId: `eq.${userId}`,
              fromEmail: `eq.${input.fromEmail}`
            }).toString()
          });

      if (input.id && (!existing || existing.length === 0)) {
        throw new Error("SMTP inbox not found");
      }

      if (existing && existing.length > 0) {
        const id = existing[0]?.id; if(!id) throw new Error("Not found");
        await supabaseRestRequest("SmtpAccount", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${id}`, userId: `eq.${userId}` }).toString(),
          body: {
            host: input.host,
            port: input.port,
            username: input.username,
            encryptedPassword: input.encryptedPassword,
            fromEmail: input.fromEmail,
            secure: input.secure,
            updatedAt: now
          }
        });
        return;
      }

      // Create new
      await supabaseRestRequest("SmtpAccount", {
        method: "POST",
        prefer: "return=representation",
        body: {
          id: randomUUID(),
          userId,
          host: input.host,
          port: input.port,
          username: input.username,
          encryptedPassword: input.encryptedPassword,
          fromEmail: input.fromEmail,
          secure: input.secure,
          createdAt: now,
          updatedAt: now
        }
      });
      return;
    } catch (err) {
      if (err instanceof Error && err.message === "SMTP inbox not found") {
        throw err;
      }
      console.error("Supabase REST upsertSmtpAccount failed:", err instanceof Error ? err.message : err);
    }
  }

  // Final fallback: write to local store (development or last resort)
  await updateStore((store) => {
    const now = new Date().toISOString();
    if (input.id) {
      const existing = store.smtpAccounts.find((entry) => entry.id === input.id && entry.userId === userId);
      if (!existing) {
        throw new Error("SMTP inbox not found");
      }
      existing.host = input.host;
      existing.port = input.port;
      existing.username = input.username;
      existing.encryptedPassword = input.encryptedPassword;
      existing.fromEmail = input.fromEmail;
      existing.secure = input.secure;
      existing.updatedAt = now;
      return;
    }

    const existing = store.smtpAccounts.find((entry) => entry.userId === userId && entry.fromEmail === input.fromEmail);
    if (existing) {
      existing.host = input.host;
      existing.port = input.port;
      existing.username = input.username;
      existing.encryptedPassword = input.encryptedPassword;
      existing.fromEmail = input.fromEmail;
      existing.secure = input.secure;
      existing.updatedAt = now;
      return;
    }

    store.smtpAccounts.push({
      id: randomUUID(),
      userId,
      host: input.host,
      port: input.port,
      username: input.username,
      encryptedPassword: input.encryptedPassword,
      fromEmail: input.fromEmail,
      secure: input.secure,
      createdAt: now,
      updatedAt: now
    });
  });
}

export async function deleteSmtpAccountForUser(userId: string, smtpAccountId: string) {
  try {
    await dbClient.smtpAccount.delete({ where: { id: smtpAccountId, userId } });
    return { deleted: true as const };
  } catch (error) {
    console.error("Primary DB deleteSmtpAccountForUser failed:", error instanceof Error ? error.message : error);
  }

  if (hasSupabaseRestAccess()) {
    try {
      await supabaseRestRequest("SmtpAccount", {
        method: "DELETE",
        query: new URLSearchParams({ id: `eq.${smtpAccountId}`, userId: `eq.${userId}` }).toString()
      });
      return { deleted: true as const };
    } catch (error) {
      console.error("Supabase REST deleteSmtpAccountForUser failed:", error instanceof Error ? error.message : error);
    }
  }

  return updateStore((store) => {
    const index = store.smtpAccounts.findIndex((entry) => entry.userId === userId && entry.id === smtpAccountId);
    if (index === -1) {
      return { deleted: false as const };
    }

    store.smtpAccounts.splice(index, 1);
    return { deleted: true as const };
  });
}

export async function listPaymentsByUserId(userId: string) {
  return withFallback<any>(
    async () =>
      dbClient.payment.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          razorpayOrderId: true,
          razorpayPaymentId: true,
          amount: true,
          currency: true,
          status: true,
          method: true,
          error: true,
          createdAt: true,
          updatedAt: true
        }
      }),
    async () => {
      const store = await loadStore();
      return store.payments
        .filter((entry) => entry.userId === userId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map((payment) => ({
          id: payment.id,
          razorpayOrderId: payment.razorpayOrderId,
          razorpayPaymentId: payment.razorpayPaymentId,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          method: payment.method,
          error: payment.error,
          createdAt: new Date(payment.createdAt),
          updatedAt: new Date(payment.updatedAt)
        })) as PaymentRecord[];
    }
  );
}

export async function countCapturedPromoRedemptions(promoCode: string) {
  const normalizedPromoCode = promoCode.trim().toUpperCase();

  return withFallback(
    async () => {
      const payments: Array<{ userId: string; notes: string | null }> =
        await dbClient.payment.findMany({
          where: { status: "CAPTURED", planId: { not: null } },
          select: {
            userId: true,
            notes: true
          }
        } as any) as any;

      const uniqueUsers = new Set(
        payments
          .filter(
            (payment) =>
              getPromoCodeFromPaymentNotes(payment.notes) === normalizedPromoCode
          )
          .map((payment) => payment.userId)
      );

      return uniqueUsers.size;
    },
    async () => {
      const store = await loadStore();
      const uniqueUsers = new Set(
        store.payments
          .filter(
            (payment) =>
              payment.status === "CAPTURED" &&
              getPromoCodeFromPaymentNotes(payment.notes) === normalizedPromoCode
          )
          .map((payment) => payment.userId)
      );

      return uniqueUsers.size;
    }
  );
}

export async function redeemPromoCodeTrial(input: {
  userId: string;
  promoCode: string;
  planId: string;
  maxRedemptions: number;
  trialDays: number;
}) {
  const normalizedPromoCode = input.promoCode.trim().toUpperCase();
  const maxRedemptions = Math.max(1, input.maxRedemptions);
  const trialDays = Math.max(1, input.trialDays);

  return withFallback(
    async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [normalizedPromoCode]);

        const userResult = await client.query<{
          id: string;
          promoCodeUsed: string | null;
        }>(
          `SELECT id, "promoCodeUsed"
           FROM "User"
           WHERE id = $1
           FOR UPDATE`,
          [input.userId]
        );

        const user = userResult.rows[0];
        if (!user) {
          await client.query("ROLLBACK");
          throw new Error("User not found");
        }

        if ((user.promoCodeUsed || "").trim().toUpperCase() === normalizedPromoCode) {
          await client.query("COMMIT");
          return { status: "already_redeemed" as const };
        }

        const redemptionCountResult = await client.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM "User"
           WHERE UPPER(COALESCE("promoCodeUsed", '')) = $1`,
          [normalizedPromoCode]
        );
        const redemptionCount = Number.parseInt(redemptionCountResult.rows[0]?.count || "0", 10);
        if (redemptionCount >= maxRedemptions) {
          await client.query("COMMIT");
          return { status: "limit_reached" as const };
        }

        const now = new Date();
        const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
        await client.query(
          `UPDATE "User"
           SET "currentPlanId" = $1,
               "subscriptionStatus" = 'ACTIVE',
               "subscriptionExpiresAt" = $2,
               "trialActive" = true,
               "trialStartedAt" = $3,
               "promoCodeUsed" = $4,
               "promoCodeUsedAt" = $3
           WHERE id = $5`,
          [input.planId, trialEndsAt.toISOString(), now.toISOString(), normalizedPromoCode, input.userId]
        );

        const auditLogId = randomUUID();
        await client.query(
          `INSERT INTO "BillingAuditLog" (id, "actorUserId", "targetUserId", action, "entityType", "entityId", metadata, "requestId", "createdAt")
           VALUES ($1, $2, $2, 'promo_code_redeemed', 'user', $2, $3, NULL, now())`,
          [
            auditLogId,
            input.userId,
            JSON.stringify({
              promoCode: normalizedPromoCode,
              planId: input.planId,
              trialDays: trialDays,
              grantedAt: now.toISOString(),
              trialEndsAt: trialEndsAt.toISOString()
            })
          ]
        );

        await client.query("COMMIT");
        return { status: "granted" as const, trialEndsAt };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async () => {
      return updateStore((store) => {
        const user = store.users.find((entry) => entry.id === input.userId);
        if (!user) {
          throw new Error("User not found");
        }

        if ((user.promoCodeUsed || "").trim().toUpperCase() === normalizedPromoCode) {
          return { status: "already_redeemed" as const };
        }

        const redemptionCount = store.users.filter(
          (entry) => (entry.promoCodeUsed || "").trim().toUpperCase() === normalizedPromoCode
        ).length;
        if (redemptionCount >= maxRedemptions) {
          return { status: "limit_reached" as const };
        }

        const now = new Date();
        const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
        user.currentPlanId = input.planId;
        user.subscriptionStatus = "ACTIVE";
        user.subscriptionExpiresAt = trialEndsAt.toISOString();
        user.trialActive = true;
        user.trialStartedAt = now.toISOString();
        user.promoCodeUsed = normalizedPromoCode;
        user.promoCodeUsedAt = now.toISOString();

        return { status: "granted" as const, trialEndsAt };
      });
    }
  );
}

export async function listTemplatesByUserId(userId: string) {
  return withFallback<any>(
    async () =>
      dbClient.template.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }]
      }),
    async () => {
      const store = await loadStore();
      return store.templates
        .filter((template) => template.userId === userId)
        .sort((left, right) => {
          if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
          return right.createdAt.localeCompare(left.createdAt);
        })
        .map((template) => ({
          id: template.id,
          userId: template.userId,
          name: template.name,
          subject: template.subject,
          message: template.message,
          isDefault: template.isDefault,
          createdAt: new Date(template.createdAt),
          updatedAt: new Date(template.updatedAt)
        }));
    }
  );
}

export async function createTemplateForUser(
  userId: string,
  input: { name: string; subject: string; message: string }
) {
  return withFallback<any>(
    async () =>
      dbClient.template.create({
        data: {
          userId,
          name: input.name,
          subject: input.subject,
          message: input.message,
          isDefault: false
        }
      }),
    async () => {
      return updateStore((store) => {
        const now = new Date().toISOString();
        const template = {
          id: randomUUID(),
          userId,
          name: input.name,
          subject: input.subject,
          message: input.message,
          isDefault: false,
          createdAt: now,
          updatedAt: now
        } satisfies StoreTemplate;

        store.templates.push(template);
        return {
          id: template.id,
          userId: template.userId,
          name: template.name,
          subject: template.subject,
          message: template.message,
          isDefault: template.isDefault,
          createdAt: new Date(template.createdAt),
          updatedAt: new Date(template.updatedAt)
        };
      });
    }
  );
}

export async function deleteTemplateForUser(userId: string, id: string) {
  return withFallback(
    async () => {
      const template = await dbClient.template.findFirst({ where: { id, userId } });
      if (!template) return { deleted: false as const, reason: "not_found" as const };
      if (template.isDefault) return { deleted: false as const, reason: "default" as const };
      await dbClient.template.delete({ where: { id } });
      return { deleted: true as const };
    },
    async () => {
      return updateStore((store) => {
        const index = store.templates.findIndex((template) => template.userId === userId && template.id === id);
        if (index === -1) return { deleted: false as const, reason: "not_found" as const };
        if (store.templates[index]?.isDefault) return { deleted: false as const, reason: "default" as const };
        store.templates.splice(index, 1);
        return { deleted: true as const };
      });
    }
  );
}

export async function getEffectivePlanFromLocalStore(userId: string) {
  const store = await loadStore();
  const user = store.users.find((entry) => entry.id === userId);
  if (!user?.currentPlanId) {
    return { planId: undefined as string | undefined, since: null as Date | null };
  }

  return {
    planId: user.currentPlanId,
    since: user.createdAt ? new Date(user.createdAt) : null
  };
}

export async function launchCampaignForUser(userId: string, campaignId: string) {
  const user = await getUserById(userId);
  const planLimits = getPlanUsageLimits(getPlanById(user?.currentPlanId));
  const featureConfig = await getCampaignFeatureConfig(campaignId);

  if (hasSupabaseRestAccess()) {
    try {
      const campaign = await getSupabaseCampaignById(userId, campaignId);

      if (campaign) {
        const [recipients, followUps, emailJobs] = await Promise.all([
          getSupabaseRecipientsByCampaignId(campaignId),
          getSupabaseFollowUpsByCampaignId(campaignId),
          getSupabaseEmailJobsByCampaignId(campaignId)
        ]);

        if (recipients.length === 0) {
          throw new Error("Campaign has no recipients");
        }

        if (followUps.length > planLimits.maxFollowUps) {
          throw new Error(`Plan supports up to ${planLimits.maxFollowUps} follow-ups`);
        }

        const alreadySent = emailJobs.some((job) => job.status === "SENT");
        if (alreadySent) {
          throw new Error("Campaign has already started and cannot be relaunched");
        }

        const now = new Date();
        let cursor = campaign.scheduledAt && new Date(campaign.scheduledAt) > now ? new Date(campaign.scheduledAt) : now;
        const firstSendByRecipient = new Map<string, Date>();
        const jobs: StoreEmailJob[] = [];
        const timestamp = now.toISOString();

        for (const recipient of recipients) {
          const sendAt = new Date(cursor);
          firstSendByRecipient.set(recipient.id, sendAt);
          const variantContent = getVariantContent(
            featureConfig.abTest,
            recipient.id,
            { subject: campaign.subject, message: campaign.message },
            campaignId
          );
          jobs.push({
            id: randomUUID(),
            userId,
            campaignId,
            recipientId: recipient.id,
            step: 1,
            subjectSnapshot: variantContent.subject,
            messageSnapshot: variantContent.message,
            sendAt: sendAt.toISOString(),
            status: "PENDING",
            attempts: 0,
            sentAt: null,
            providerId: null,
            error: null,
            createdAt: timestamp,
            updatedAt: timestamp
          });
          cursor = new Date(cursor.getTime() + 60 * 1000);
        }

        for (const followUp of followUps) {
          for (const recipient of recipients) {
            const firstSend = firstSendByRecipient.get(recipient.id);
            if (!firstSend) continue;

            const sendAt = new Date(firstSend.getTime() + followUp.delayDays * 24 * 60 * 60 * 1000);
            jobs.push({
              id: randomUUID(),
              userId,
              campaignId,
              recipientId: recipient.id,
              step: followUp.step,
              subjectSnapshot: followUp.subject,
              messageSnapshot: followUp.message,
              sendAt: sendAt.toISOString(),
              status: "PENDING",
              attempts: 0,
              sentAt: null,
              providerId: null,
              error: null,
              createdAt: timestamp,
              updatedAt: timestamp
            });
          }
        }

        await supabaseRestRequest("EmailJob", {
          method: "DELETE",
          query: new URLSearchParams({
            campaignId: `eq.${campaignId}`,
            status: "in.(PENDING,PROCESSING,FAILED,CANCELED)"
          }).toString()
        });

        if (jobs.length > 0) {
          await supabaseRestRequest("EmailJob", {
            method: "POST",
            body: jobs
          });
        }

        const nextStatus = campaign.scheduledAt && new Date(campaign.scheduledAt) > now ? "SCHEDULED" : "RUNNING";
        await supabaseRestRequest("Campaign", {
          method: "PATCH",
          query: new URLSearchParams({ id: `eq.${campaignId}` }).toString(),
          body: {
            status: nextStatus,
            updatedAt: timestamp
          }
        });

        return {
          queued: jobs.length,
          status: nextStatus === "SCHEDULED" ? "scheduled" : "running"
        };
      }
    } catch (error) {
      console.error("Supabase REST launchCampaignForUser failed:", error instanceof Error ? error.message : error);
    }
  }

  const launchOutcome = await updateStore((store) => {
    const campaign = store.campaigns.find((entry) => entry.id === campaignId && entry.userId === userId);
    if (!campaign) {
      throw new Error("Campaign not found");
    }

    const recipients = store.recipients.filter((recipient) => recipient.campaignId === campaignId);
    if (recipients.length === 0) {
      throw new Error("Campaign has no recipients");
    }

    const followUps = store.followUps
      .filter((followUp) => followUp.campaignId === campaignId)
      .sort((left, right) => left.step - right.step);

    if (followUps.length > planLimits.maxFollowUps) {
      throw new Error(`Plan supports up to ${planLimits.maxFollowUps} follow-ups`);
    }

    const alreadySent = store.emailJobs.some((job) => job.campaignId === campaignId && job.status === "SENT");
    if (alreadySent) {
      throw new Error("Campaign has already started and cannot be relaunched");
    }

    store.emailJobs = store.emailJobs.filter(
      (job) => !(job.campaignId === campaignId && ["PENDING", "PROCESSING", "FAILED", "CANCELED"].includes(job.status))
    );

    const now = new Date();
    let cursor = campaign.scheduledAt && new Date(campaign.scheduledAt) > now
      ? new Date(campaign.scheduledAt)
      : new Date(now.getTime() - 2000);
    const firstSendByRecipient = new Map<string, Date>();
    const jobs: StoreEmailJob[] = [];
    const staggerIntervalMs = process.env.NODE_ENV !== "production" ? 10 * 1000 : 60 * 1000;

    for (const recipient of recipients) {
      const sendAt = new Date(cursor);
      firstSendByRecipient.set(recipient.id, sendAt);
      const variantContent = getVariantContent(
        featureConfig.abTest,
        recipient.id,
        { subject: campaign.subject, message: campaign.message },
        campaignId
      );
      jobs.push({
        id: randomUUID(),
        userId,
        campaignId,
        recipientId: recipient.id,
        step: 1,
        subjectSnapshot: variantContent.subject,
        messageSnapshot: variantContent.message,
        sendAt: sendAt.toISOString(),
        status: "PENDING",
        attempts: 0,
        sentAt: null,
        providerId: null,
        error: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });
      cursor = new Date(cursor.getTime() + staggerIntervalMs);
    }

    for (const followUp of followUps) {
      for (const recipient of recipients) {
        const firstSend = firstSendByRecipient.get(recipient.id);
        if (!firstSend) continue;
        const sendAt = new Date(firstSend.getTime() + followUp.delayDays * 24 * 60 * 60 * 1000);
        jobs.push({
          id: randomUUID(),
          userId,
          campaignId,
          recipientId: recipient.id,
          step: followUp.step,
          subjectSnapshot: followUp.subject,
          messageSnapshot: followUp.message,
          sendAt: sendAt.toISOString(),
          status: "PENDING",
          attempts: 0,
          sentAt: null,
          providerId: null,
          error: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }
    }

    store.emailJobs.push(...jobs);
    campaign.status = campaign.scheduledAt && new Date(campaign.scheduledAt) > now ? "SCHEDULED" : "RUNNING";
    campaign.updatedAt = new Date().toISOString();

    return {
      queued: jobs.length,
      status: campaign.status === "SCHEDULED" ? "scheduled" : "running"
    };
  });

  if (launchOutcome.status === "running") {
    // Immediately process the first due email so it goes out immediately upon launch!
    void processDueQueueLocal(1).catch((err) => {
      console.error("[Immediate local dispatch error]:", err);
    });
  }

  return launchOutcome;
}

export async function processDueQueueLocal(maxJobs = 30) {
  if (hasSupabaseRestAccess()) {
    try {
      const dueJobs = await getSupabasePendingEmailJobs(maxJobs);

      if (dueJobs.length === 0) {
        return { processed: 0, sent: 0, failed: 0 };
      }

      const smtpByUser = new Map<string, SmtpAccountRecord[]>();
      const uniqueUserIds = Array.from(new Set(dueJobs.map((job) => job.userId)));
      const [smtpAccounts, users] = await Promise.all([
        Promise.all(uniqueUserIds.map((userId) => listSmtpAccountsByUserId(userId))),
        Promise.all(uniqueUserIds.map((userId) => getUserById(userId)))
      ]);

      for (let index = 0; index < uniqueUserIds.length; index += 1) {
        const accs = smtpAccounts[index] ?? []; smtpByUser.set(uniqueUserIds[index] as string, accs);
      }

      let sent = 0;
      let failed = 0;

      for (const job of dueJobs) {
        const smtpAccountsForUser = smtpByUser.get(job.userId) || [];
        const user = users[uniqueUserIds.indexOf(job.userId)];

        if (smtpAccountsForUser.length === 0) {
          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "FAILED",
              error: "No SMTP configuration found",
              updatedAt: new Date().toISOString()
            }
          });
          failed += 1;
          continue;
        }

        const smtp = await pickEligibleSmtpAccountLocal(smtpAccountsForUser, {
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          ...(user?.currentPlanId ? {planId: user.currentPlanId} : {})
        });
        if (!smtp) {
          continue;
        }


        const accessible = await hasAccessibleSubscription(
          user?.currentPlanId,
          user?.subscriptionStatus,
          user?.subscriptionExpiresAt,
          user?.id
        );

        if (!accessible || !user) {
          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "FAILED",
              error: "Active subscription required",
              updatedAt: new Date().toISOString()
            }
          });
          failed += 1;
          continue;
        }

        const limits = getPlanUsageLimits(getPlanById(user.currentPlanId));
        const [sentToday, sentMonth] = await Promise.all([
          countSentEmailLogsForUser(job.userId, startOfUtcDay()),
          countSentEmailLogsForUser(job.userId, startOfUtcMonth())
        ]);
        if (sentToday >= limits.dailyLimit || sentMonth >= limits.monthlyLimit) {
          const quotaMessage =
            sentToday >= limits.dailyLimit
              ? "Daily plan sending quota reached. Waiting for the next UTC day before sending more."
              : "Monthly plan sending quota reached. Waiting for the next UTC month before sending more.";

          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "PENDING",
              error: quotaMessage,
              updatedAt: new Date().toISOString()
            }
          });
          continue;
        }

        const recipient = await getSupabaseRecipientById(job.recipientId);
        const campaign = await getSupabaseCampaignById(job.userId, job.campaignId);

        if (!recipient || !campaign) {
          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "FAILED",
              error: "Recipient or campaign not found",
              updatedAt: new Date().toISOString()
            }
          });
          failed += 1;
          continue;
        }

        try {
          const personalizedSubject = personalizeContent(job.subjectSnapshot, {
            name: recipient.name || recipient.email,
            company: recipient.company || ""
          });

          const personalizedMessage = personalizeContent(job.messageSnapshot, {
            name: recipient.name || recipient.email,
            company: recipient.company || ""
          });

          // Staggered sending optimization: Add a randomized delay (30-50s) to avoid 
          // bursting the SMTP provider, spreading sends naturally over time.
          const randomDelayMs = Math.floor(Math.random() * (50 - 30 + 1) + 30) * 1000;
          await delay(randomDelayMs);

          await sendCampaignEmail({
            provider: smtp.host === "gmail" || smtp.host === "gmail-api" ? "gmail" : "smtp",
            smtp: {
              userId: smtp.userId,
              host: smtp.host,
              port: smtp.port,
              username: smtp.username,
              encryptedPassword: smtp.encryptedPassword,
              fromEmail: smtp.fromEmail,
              secure: smtp.secure,
              ...(smtp.id ? { id: smtp.id } : {})
            },
            to: recipient.email,
            subject: personalizedSubject,
            text: personalizedMessage
          });

          const now = new Date().toISOString();

          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "SENT",
              sentAt: now,
              error: null,
              updatedAt: now,
              attempts: job.attempts + 1
            }
          });

          await supabaseRestRequest("Recipient", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${recipient.id}` }).toString(),
            body: {
              status: "SENT"
            }
          });

          await supabaseRestRequest("EmailLog", {
            method: "POST",
            body: {
              id: randomUUID(),
              userId: job.userId,
              campaignId: job.campaignId,
              recipientId: job.recipientId,
              step: job.step,
              toEmail: recipient.email,
              subject: personalizedSubject,
              createdAt: now,
              status: "SENT",
              providerId: null,
              error: null
            }
          });

          await createUsageEventForSend({
            userId: job.userId,
            campaignId: job.campaignId,
            recipientId: job.recipientId,
            step: job.step,
            createdAt: new Date(now)
          });
          await recordWarmupSend(job.userId, smtp.fromEmail);

          sent += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown error";
          const isReconnect = message === "gmail_reconnect_required";
          const userFacingMsg = isReconnect
            ? "Gmail connection expired. Please reconnect your Gmail account to continue sending."
            : message;
          const saveErrorMsg = isReconnect ? "gmail_reconnect_required" : userFacingMsg;

          await supabaseRestRequest("EmailJob", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.id}` }).toString(),
            body: {
              status: "FAILED",
              error: saveErrorMsg,
              updatedAt: new Date().toISOString(),
              attempts: job.attempts + 1
            }
          });

          await supabaseRestRequest("Recipient", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${job.recipientId}` }).toString(),
            body: {
              status: "FAILED"
            }
          });

          await supabaseRestRequest("EmailLog", {
            method: "POST",
            body: {
              id: randomUUID(),
              userId: job.userId,
              campaignId: job.campaignId,
              recipientId: job.recipientId,
              step: job.step,
              toEmail: recipient.email,
              subject: job.subjectSnapshot,
              createdAt: new Date().toISOString(),
              status: "FAILED",
              providerId: null,
              error: userFacingMsg
            }
          });

          failed += 1;
        }
      }

      const touchedCampaignIds = Array.from(new Set(dueJobs.map((job) => job.campaignId)));
      for (const campaignId of touchedCampaignIds) {
        const jobs = await getSupabaseEmailJobsByCampaignId(campaignId);
        const nextStatus = deriveCampaignTerminalStatus(jobs);
        if (nextStatus) {
          await supabaseRestRequest("Campaign", {
            method: "PATCH",
            query: new URLSearchParams({ id: `eq.${campaignId}` }).toString(),
            body: {
              status: nextStatus,
              updatedAt: new Date().toISOString()
            }
          });
        }
      }

      return { processed: dueJobs.length, sent, failed };
    } catch (error) {
      console.error("Supabase REST processDueQueueLocal failed:", error instanceof Error ? error.message : error);
    }
  }

  return updateStore(async (store) => {
    const now = new Date();
    const dueJobs = store.emailJobs
      .filter((job) => job.status === "PENDING" && new Date(job.sendAt) <= now)
      .slice(0, maxJobs);

    if (dueJobs.length === 0) {
      return { processed: 0, sent: 0, failed: 0 };
    }

    let sent = 0;
    let failed = 0;

    for (const job of dueJobs) {
      try {
        const user = store.users.find((entry) => entry.id === job.userId);
        const accessible = await hasAccessibleSubscription(
          user?.currentPlanId,
          user?.subscriptionStatus,
          user?.subscriptionExpiresAt,
          user?.id
        );

        if (!accessible || !user) {
          job.status = "FAILED";
          job.error = "Active subscription required";
          job.updatedAt = new Date().toISOString();
          failed++;
          continue;
        }

        const limits = getPlanUsageLimits(getPlanById(user.currentPlanId));
        const sentToday = store.usageEvents.filter(
          (event) =>
            event.userId === job.userId &&
            event.eventType === "EMAIL_SENT" &&
            new Date(event.createdAt) >= startOfUtcDay()
        ).length;
        const sentMonth = store.usageEvents.filter(
          (event) =>
            event.userId === job.userId &&
            event.eventType === "EMAIL_SENT" &&
            new Date(event.createdAt) >= startOfUtcMonth()
        ).length;
        if (sentToday >= limits.dailyLimit || sentMonth >= limits.monthlyLimit) {
          job.error =
            sentToday >= limits.dailyLimit
              ? "Daily plan sending quota reached. Waiting for the next UTC day before sending more."
              : "Monthly plan sending quota reached. Waiting for the next UTC month before sending more.";
          job.updatedAt = new Date().toISOString();
          continue;
        }

        // Get SMTP config
        const smtpAccounts = store.smtpAccounts.filter((smtpAccount) => smtpAccount.userId === job.userId);
        if (smtpAccounts.length === 0) {
          job.status = "FAILED";
          job.error = "No SMTP configuration found";
          job.updatedAt = new Date().toISOString();
          failed++;
          continue;
        }

        const smtp = await pickEligibleSmtpAccountLocal(smtpAccounts, {
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          planId: user.currentPlanId
        });
        if (!smtp) {
          continue;
        }


        // Get recipient and campaign details
        const recipient = store.recipients.find(r => r.id === job.recipientId);
        const campaign = store.campaigns.find(c => c.id === job.campaignId);
        
        if (!recipient || !campaign) {
          job.status = "FAILED";
          job.error = "Recipient or campaign not found";
          job.updatedAt = new Date().toISOString();
          failed++;
          continue;
        }

        // Personalize content
        const personalizedSubject = personalizeContent(job.subjectSnapshot, {
          name: recipient.name || recipient.email,
          company: recipient.company || "",
        });

        const personalizedMessage = personalizeContent(job.messageSnapshot, {
          name: recipient.name || recipient.email,
          company: recipient.company || "",
        });

        // Staggered sending optimization: Add a randomized delay to avoid 
        // bursting the SMTP provider, spreading sends naturally over time.
        const randomDelayMs = process.env.NODE_ENV === "production"
          ? Math.floor(Math.random() * (50 - 30 + 1) + 30) * 1000
          : 500;
        await delay(randomDelayMs);

        // Send email via Gmail/SMTP
        await sendCampaignEmail({
          provider: smtp.host === "gmail" || smtp.host === "gmail-api" ? "gmail" : "smtp",
          smtp: {
            userId: smtp.userId,
            host: smtp.host,
            port: smtp.port,
            username: smtp.username,
            encryptedPassword: smtp.encryptedPassword,
            fromEmail: smtp.fromEmail,
            secure: smtp.secure,
            ...(smtp.id ? { id: smtp.id } : {})
          },
          to: recipient.email,
          subject: personalizedSubject,
          text: personalizedMessage
        });

        job.status = "SENT";
        job.sentAt = new Date().toISOString();
        sent++;

        // Create email log
        const emailLog: StoreEmailLog = {
          id: randomUUID(),
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          step: job.step,
          toEmail: recipient.email,
          subject: personalizedSubject,
          createdAt: new Date().toISOString(),
          status: "SENT",
          providerId: null,
          error: null
        };
        store.emailLogs.push(emailLog);

        store.usageEvents.push({
          id: randomUUID(),
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          step: job.step,
          eventType: "EMAIL_SENT",
          createdAt: emailLog.createdAt
        });
        await recordWarmupSend(job.userId, smtp.fromEmail);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown error";
        const isReconnect = message === "gmail_reconnect_required";
        const userFacingMsg = isReconnect
          ? "Gmail connection expired. Please reconnect your Gmail account to continue sending."
          : message;

        job.status = "FAILED";
        job.error = isReconnect ? "gmail_reconnect_required" : userFacingMsg;
        failed++;
        
        const recipient = store.recipients.find(r => r.id === job.recipientId);
        if (recipient) {
          recipient.status = "FAILED";
        }
        
        store.emailLogs.push({
          id: randomUUID(),
          userId: job.userId,
          campaignId: job.campaignId,
          recipientId: job.recipientId,
          step: job.step,
          toEmail: recipient?.email || "",
          subject: job.subjectSnapshot,
          createdAt: new Date().toISOString(),
          status: "FAILED",
          providerId: null,
          error: userFacingMsg
        });
      }
      job.updatedAt = new Date().toISOString();
    }

    const touchedCampaignIds = Array.from(new Set(dueJobs.map((job) => job.campaignId)));
    for (const campaignId of touchedCampaignIds) {
      const jobs = store.emailJobs.filter((job) => job.campaignId === campaignId);
      const nextStatus = deriveCampaignTerminalStatus(jobs);
      const campaign = store.campaigns.find((entry) => entry.id === campaignId);

      if (campaign && nextStatus) {
        campaign.status = nextStatus;
        campaign.updatedAt = new Date().toISOString();
      }
    }

    return { processed: dueJobs.length, sent, failed };
  });
}

export async function getEmailJobCountsLocal() {
  const store = normalizeStore(await loadStore());
  const now = new Date();
  let due = 0;
  let claimed = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const job of store.emailJobs) {
    if (job.status === "PENDING" && new Date(job.sendAt) <= now) {
      due++;
    } else if (job.status === "PROCESSING") {
      claimed++;
    } else if (job.status === "SENT") {
      sent++;
    } else if (job.status === "FAILED") {
      failed++;
    } else if (job.status === "CANCELED") {
      skipped++;
    }
  }

  return {
    due,
    claimed,
    sent,
    failed,
    completed: sent,
    skipped
  };
}

export async function getLocalCampaignDetailById(userId: string, campaignId: string) {
  if (hasSupabaseRestAccess()) {
    try {
      const campaign = await getSupabaseCampaignById(userId, campaignId);
      if (campaign) {
        const [recipients, followUps, emailLogs, emailJobs] = await Promise.all([
          getSupabaseRecipientsByCampaignId(campaignId),
          getSupabaseFollowUpsByCampaignId(campaignId),
          getSupabaseEmailLogsByCampaignId(campaignId),
          getSupabaseEmailJobsByCampaignId(campaignId)
        ]);

        const pendingJobsCount = emailJobs.filter((job) => ["PENDING", "PROCESSING"].includes(job.status)).length;
        const sentLogsCount = emailLogs.filter((log) => log.status === "SENT").length;
        const failedLogsCount = emailLogs.filter((log) => log.status === "FAILED").length;
        const blockedReason = getBlockedJobReason(emailJobs);

        return {
          campaign: {
            id: campaign.id,
            name: campaign.name,
            subject: campaign.subject,
            message: campaign.message,
            status: campaign.status,
            scheduledAt: campaign.scheduledAt
          },
          recipients: recipients.map((recipient) => ({
            id: recipient.id,
            email: recipient.email,
            name: recipient.name,
            company: recipient.company,
            status: recipient.status
          })),
          followUps: followUps.map((followUp) => ({
            id: followUp.id,
            step: followUp.step,
            delayDays: followUp.delayDays,
            subject: followUp.subject,
            message: followUp.message
          })),
          emailJobs: emailJobs.map((job) => ({
            id: job.id,
            recipientId: job.recipientId,
            sendAt: new Date(job.sendAt),
            step: job.step,
            status: job.status
          })),
          emailLogs: emailLogs.map((log) => ({
            id: log.id,
            recipientId: log.recipientId,
            createdAt: new Date(log.createdAt),
            toEmail: log.toEmail,
            step: log.step,
            status: log.status,
            error: log.error
          })),
          progressCounts: {
            pendingJobs: pendingJobsCount,
            sentLogs: sentLogsCount,
            failedLogs: failedLogsCount,
            blockedReason
          }
        };
      }
    } catch (error) {
      console.error("Supabase REST getLocalCampaignDetailById failed:", error instanceof Error ? error.message : error);
    }
  }

  let store = await loadStore();
  let campaign = store.campaigns.find((entry) => entry.userId === userId && entry.id === campaignId);

  // In non-production, if not found by exact userId match, match by campaignId across any dev account
  if (!campaign && process.env.NODE_ENV !== "production") {
    campaign = store.campaigns.find((entry) => entry.id === campaignId);
  }

  // If still not found, force fresh disk reload in case another process just wrote it
  if (!campaign) {
    try {
      const raw = await fs.readFile(STORE_PATH, "utf8");
      store = normalizeStore(JSON.parse(raw) as Partial<LocalStore>);
      cachedStore = store;
      campaign = store.campaigns.find((entry) => entry.id === campaignId);
    } catch {}
  }

  if (!campaign) return null;
  const targetCampaignId = campaign.id;

  const recipients = store.recipients
    .filter((recipient) => recipient.campaignId === targetCampaignId)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const followUps = store.followUps
    .filter((followUp) => followUp.campaignId === targetCampaignId)
    .sort((left, right) => left.step - right.step);
  const emailLogs = store.emailLogs
    .filter((log) => log.campaignId === targetCampaignId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 300);
  const emailJobs = store.emailJobs
    .filter((job) => job.campaignId === targetCampaignId)
    .sort((left, right) => left.step - right.step || left.sendAt.localeCompare(right.sendAt));
  const pendingJobsCount = store.emailJobs.filter(
    (job) => job.campaignId === targetCampaignId && ["PENDING", "PROCESSING"].includes(job.status)
  ).length;
  const sentLogsCount = store.emailLogs.filter(
    (log) => log.campaignId === targetCampaignId && log.status === "SENT"
  ).length;
  const failedLogsCount = store.emailLogs.filter(
    (log) => log.campaignId === targetCampaignId && log.status === "FAILED"
  ).length;
  const blockedReason = getBlockedJobReason(emailJobs);

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      subject: campaign.subject,
      message: campaign.message,
      status: campaign.status,
      scheduledAt: campaign.scheduledAt
    },
    recipients: recipients.map((recipient) => ({
      id: recipient.id,
      email: recipient.email,
      name: recipient.name,
      company: recipient.company,
      status: recipient.status
    })),
    followUps: followUps.map((followUp) => ({
      id: followUp.id,
      step: followUp.step,
      delayDays: followUp.delayDays,
      subject: followUp.subject,
      message: followUp.message
    })),
    emailJobs: emailJobs.map((job) => ({
      id: job.id,
      recipientId: job.recipientId,
      sendAt: new Date(job.sendAt),
      step: job.step,
      status: job.status
    })),
    emailLogs: emailLogs.map((log) => ({
      id: log.id,
      recipientId: log.recipientId,
      createdAt: new Date(log.createdAt),
      toEmail: log.toEmail,
      step: log.step,
      status: log.status,
      error: log.error
    })),
    progressCounts: {
      pendingJobs: pendingJobsCount,
      sentLogs: sentLogsCount,
      failedLogs: failedLogsCount,
      blockedReason
    }
  };
}

export async function getLocalUserCampaignSummaries(userId: string, limit?: number) {
  if (hasSupabaseRestAccess()) {
    try {
      const campaigns = await getSupabaseCampaignsByUserId(userId, limit);
      if (campaigns.length > 0) {
        return Promise.all(
          campaigns.map(async (campaign) => {
            const [recipients, emailJobs, emailLogs] = await Promise.all([
              getSupabaseRecipientsByCampaignId(campaign.id),
              getSupabaseEmailJobsByCampaignId(campaign.id),
              getSupabaseEmailLogsByCampaignId(campaign.id, 1000)
            ]);

            const sent = emailLogs.filter((log) => log.status === "SENT").length;
            const failed = emailLogs.filter((log) => log.status === "FAILED").length;
            const done = sent + failed;
            const percent = emailJobs.length > 0 ? Math.min(100, Math.round((done / emailJobs.length) * 100)) : 0;
            const blockedReason = getBlockedJobReason(emailJobs);

            return {
              id: campaign.id,
              name: campaign.name,
              subject: campaign.subject,
              message: campaign.message,
              status: campaign.status,
              scheduledAt: campaign.scheduledAt ? new Date(campaign.scheduledAt) : null,
              createdAt: new Date(campaign.createdAt),
              updatedAt: new Date(campaign.updatedAt),
              _count: {
                recipients: recipients.length,
                emailJobs: emailJobs.length,
                emailLogs: done
              },
              stats: { sent, failed, done, percent, blockedReason }
            };
          })
        );
      }
    } catch (error) {
      console.error("Supabase REST getLocalUserCampaignSummaries failed:", error instanceof Error ? error.message : error);
    }
  }

  const store = await loadStore();
  const campaigns = store.campaigns
    .filter((campaign) => campaign.userId === userId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

  const limitedCampaigns = typeof limit === "number" ? campaigns.slice(0, limit) : campaigns;
  if (limitedCampaigns.length === 0) return [];

  return limitedCampaigns.map((campaign) => {
    const recipientCount = store.recipients.filter((recipient) => recipient.campaignId === campaign.id).length;
    const emailJobs = store.emailJobs.filter((job) => job.campaignId === campaign.id);
    const emailLogs = store.emailLogs.filter((log) => log.campaignId === campaign.id);
    const sent = emailLogs.filter((log) => log.status === "SENT").length;
    const failed = emailLogs.filter((log) => log.status === "FAILED").length;
    const done = sent + failed;
    const percent = emailJobs.length > 0 ? Math.min(100, Math.round((done / emailJobs.length) * 100)) : 0;
    const blockedReason = getBlockedJobReason(emailJobs);

    return {
      id: campaign.id,
      name: campaign.name,
      subject: campaign.subject,
      message: campaign.message,
      status: campaign.status,
      scheduledAt: campaign.scheduledAt ? new Date(campaign.scheduledAt) : null,
      createdAt: new Date(campaign.createdAt),
      updatedAt: new Date(campaign.updatedAt),
      _count: {
        recipients: recipientCount,
        emailJobs: emailJobs.length,
        emailLogs: sent + failed
      },
      stats: { sent, failed, done, percent, blockedReason }
    };
  });
}

export async function getLocalUserDashboardStats(userId: string) {
  if (hasSupabaseRestAccess()) {
    try {
      const campaigns = await getSupabaseCampaignsByUserId(userId);
      const runningCount = campaigns.filter((campaign) => ["RUNNING", "SCHEDULED"].includes(campaign.status)).length;
      const [sentToday, sentMonth] = await Promise.all([
        countSupabaseSentEmailLogsForUser(userId, new Date(new Date().setUTCHours(0, 0, 0, 0))),
        countSupabaseSentEmailLogsForUser(
          userId,
          new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
        )
      ]);

      return { sentToday, sentMonth, runningCount };
    } catch (error) {
      console.error("Supabase REST getLocalUserDashboardStats failed:", error instanceof Error ? error.message : error);
    }
  }

  const store = await loadStore();
  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));

  const campaigns = store.campaigns.filter((campaign) => campaign.userId === userId);
  const runningCount = campaigns.filter((campaign) => ["RUNNING", "SCHEDULED"].includes(campaign.status)).length;
  const sentTodayFromUsage = store.usageEvents.filter(
    (event) => event.userId === userId && event.eventType === "EMAIL_SENT" && new Date(event.createdAt) >= startOfToday
  ).length;
  const sentMonthFromUsage = store.usageEvents.filter(
    (event) => event.userId === userId && event.eventType === "EMAIL_SENT" && new Date(event.createdAt) >= startOfMonth
  ).length;

  if (sentTodayFromUsage > 0 || sentMonthFromUsage > 0) {
    return { sentToday: sentTodayFromUsage, sentMonth: sentMonthFromUsage, runningCount };
  }

  const campaignIds = campaigns.map((campaign) => campaign.id);
  const sentToday = store.emailLogs.filter(
    (log) => campaignIds.includes(log.campaignId) && log.status === "SENT" && new Date(log.createdAt) >= startOfToday
  ).length;
  const sentMonth = store.emailLogs.filter(
    (log) => campaignIds.includes(log.campaignId) && log.status === "SENT" && new Date(log.createdAt) >= startOfMonth
  ).length;

  return { sentToday, sentMonth, runningCount };
}

export async function clearCampaignHistoryForUser(userId: string) {
  return withFallback(
    async () => {
      const campaignRows = (await dbClient.$queryRaw`
        SELECT id FROM "Campaign" WHERE "userId" = ${userId}
      `) as Array<{ id: string }>;
      const campaignIds = campaignRows.map((row) => row.id);

      if (campaignIds.length === 0) {
        return {
          deletedCampaigns: 0,
          deletedRecipients: 0,
          deletedFollowUps: 0,
          deletedEmailJobs: 0,
          deletedEmailLogs: 0
        };
      }

      type TxClient = {
        query: (sql: string, params?: unknown[]) => Promise<{ rowCount?: number }>;
      };

      const [emailLogs, emailJobs, recipients, followUps, campaigns] = (await dbClient.$transaction([
        (client: TxClient) => client.query('DELETE FROM "EmailLog" WHERE "campaignId" = ANY($1::text[])', [campaignIds]),
        (client: TxClient) => client.query('DELETE FROM "EmailJob" WHERE "campaignId" = ANY($1::text[])', [campaignIds]),
        (client: TxClient) =>
          client.query('DELETE FROM "Recipient" WHERE "campaignId" = ANY($1::text[])', [campaignIds]),
        (client: TxClient) =>
          client.query('DELETE FROM "FollowUp" WHERE "campaignId" = ANY($1::text[])', [campaignIds]),
        (client: TxClient) => client.query('DELETE FROM "Campaign" WHERE id = ANY($1::text[])', [campaignIds])
      ])) as Array<{ rowCount?: number }>;

      return {
        deletedCampaigns: campaigns?.rowCount ?? 0,
        deletedRecipients: recipients?.rowCount ?? 0,
        deletedFollowUps: followUps?.rowCount ?? 0,
        deletedEmailJobs: emailJobs?.rowCount ?? 0,
        deletedEmailLogs: emailLogs?.rowCount ?? 0
      };
    },
    async () => {
      if (hasSupabaseRestAccess()) {
        try {
          const campaigns = await getSupabaseCampaignsByUserId(userId);
          const campaignIds = campaigns.map((campaign) => campaign.id);

          if (campaignIds.length === 0) {
            return {
              deletedCampaigns: 0,
              deletedRecipients: 0,
              deletedFollowUps: 0,
              deletedEmailJobs: 0,
              deletedEmailLogs: 0
            };
          }

          let deletedRecipients = 0;
          let deletedFollowUps = 0;

          const [emailLogsCounts, emailJobsCounts, recipientsByCampaign, followUpsByCampaign] = await Promise.all([
            Promise.all(campaignIds.map((campaignId) => getSupabaseEmailLogsByCampaignId(campaignId, 1000))),
            Promise.all(campaignIds.map((campaignId) => getSupabaseEmailJobsByCampaignId(campaignId))),
            Promise.all(campaignIds.map((campaignId) => getSupabaseRecipientsByCampaignId(campaignId))),
            Promise.all(campaignIds.map((campaignId) => getSupabaseFollowUpsByCampaignId(campaignId)))
          ]);

          const deletedEmailLogs = emailLogsCounts.reduce((total, logs) => total + logs.length, 0);
          const deletedEmailJobs = emailJobsCounts.reduce((total, jobs) => total + jobs.length, 0);

          for (const recipients of recipientsByCampaign) {
            deletedRecipients += recipients.length;
          }

          for (const followUps of followUpsByCampaign) {
            deletedFollowUps += followUps.length;
          }

          for (const campaignId of campaignIds) {
            await Promise.all([
              supabaseRestRequest("EmailLog", {
                method: "DELETE",
                query: new URLSearchParams({ campaignId: `eq.${campaignId}` }).toString()
              }),
              supabaseRestRequest("EmailJob", {
                method: "DELETE",
                query: new URLSearchParams({ campaignId: `eq.${campaignId}` }).toString()
              }),
              supabaseRestRequest("Recipient", {
                method: "DELETE",
                query: new URLSearchParams({ campaignId: `eq.${campaignId}` }).toString()
              }),
              supabaseRestRequest("FollowUp", {
                method: "DELETE",
                query: new URLSearchParams({ campaignId: `eq.${campaignId}` }).toString()
              })
            ]);
          }

          await supabaseRestRequest("Campaign", {
            method: "DELETE",
            query: new URLSearchParams({ userId: `eq.${userId}` }).toString()
          });

          return {
            deletedCampaigns: campaignIds.length,
            deletedRecipients,
            deletedFollowUps,
            deletedEmailJobs,
            deletedEmailLogs
          };
        } catch (error) {
          console.error("Supabase REST clearCampaignHistoryForUser failed:", error instanceof Error ? error.message : error);
        }
      }

      return updateStore((store) => {
        const campaignIds = store.campaigns.filter((c) => c.userId === userId).map((c) => c.id);
        if (campaignIds.length === 0) {
          return {
            deletedCampaigns: 0,
            deletedRecipients: 0,
            deletedFollowUps: 0,
            deletedEmailJobs: 0,
            deletedEmailLogs: 0
          };
        }

        const deletedEmailLogs = store.emailLogs.filter((log) => log.userId === userId).length;
        const deletedEmailJobs = store.emailJobs.filter((job) => job.userId === userId).length;
        const deletedRecipients = store.recipients.filter((recipient) => campaignIds.includes(recipient.campaignId)).length;
        const deletedFollowUps = store.followUps.filter((followUp) => campaignIds.includes(followUp.campaignId)).length;
        const deletedCampaigns = campaignIds.length;

        store.emailLogs = store.emailLogs.filter((log) => log.userId !== userId);
        store.emailJobs = store.emailJobs.filter((job) => job.userId !== userId);
        store.recipients = store.recipients.filter((recipient) => !campaignIds.includes(recipient.campaignId));
        store.followUps = store.followUps.filter((followUp) => !campaignIds.includes(followUp.campaignId));
        store.campaigns = store.campaigns.filter((campaign) => campaign.userId !== userId);

        return {
          deletedCampaigns,
          deletedRecipients,
          deletedFollowUps,
          deletedEmailJobs,
          deletedEmailLogs
        };
      });
    }
  );
}

export async function getLocalStoreUsersCount(): Promise<number> {
  const store = await loadStore();
  return store.users.length;
}

export async function getLocalStoreQueueCounts() {
  const store = await loadStore();
  const now = Date.now();
  let due = 0;
  let claimed = 0;
  let failed = 0;
  let stuck = 0;
  let processing = 0;
  let cancelled = 0;

  for (const job of store.emailJobs) {
    const sendAt = new Date(job.sendAt).getTime();
    if (job.status === "PENDING" && sendAt <= now) due++;
    if (job.status === "PROCESSING") claimed++;
    if (job.status === "FAILED") failed++;
    if (job.status === "PROCESSING" && new Date(job.updatedAt).getTime() <= now - 15 * 60 * 1000) stuck++;
    if (job.status === "PENDING" || job.status === "PROCESSING") processing++;
    if (job.status === "CANCELED") cancelled++;
  }

  return { due, claimed, failed, recovered: 0, stuck, processing, skipped: 0, cancelled };
}

export async function getLocalUserEmailLogs(userId: string) {
  const store = await loadStore();
  return store.emailLogs.filter((log) => log.userId === userId);
}

export async function getLocalUserPayments(userId: string) {
  const store = await loadStore();
  return store.payments.filter((payment) => payment.userId === userId);
}
