import { randomUUID } from "crypto";
import { pool } from "@/lib/db";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";

export type SuppressionReason =
  | "unsubscribe"
  | "hard_bounce"
  | "soft_bounce"
  | "complaint"
  | "manual";

export type SuppressionSource = "unsubscribe_link" | "webhook" | "manual_upload" | "auto";

export type DeliveryStatus = "sent" | "delivered" | "bounced" | "complained";

export type SuppressionEntry = {
  id: string;
  userId: string;
  email: string;
  reason: SuppressionReason;
  source: SuppressionSource;
  campaignId: string | null;
  createdAt: string;
};

export type SenderReputationRecord = {
  userId: string;
  sendingDomain: string | null;
  softBounceFlags: number;
  campaignsPausedAt: string | null;
  campaignsPausedReason: string | null;
  lastBounceRateCheckAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function getSuppressedEmailsSet(userId: string, emails: string[]): Promise<Set<string>> {
  const normalized = Array.from(new Set(emails.map((email) => normalizeEmail(email)).filter(Boolean)));
  const suppressed = new Set<string>();
  if (normalized.length === 0) {
    return suppressed;
  }

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return suppressed;
  }

  try {
    const CHUNK_SIZE = 1000;
    for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
      const chunk = normalized.slice(i, i + CHUNK_SIZE);
      const result = await pool.query<{ email: string }>(
        'SELECT lower(email) AS email FROM "SuppressionEntry" WHERE "userId" = $1 AND lower(email) = ANY($2::text[])',
        [userId, chunk]
      );
      for (const row of result.rows) {
        if (row.email) {
          suppressed.add(row.email.toLowerCase());
        }
      }
    }
    return suppressed;
  } catch (error) {
    if (process.env.NODE_ENV !== "production" && isDatabaseUnavailable(error)) {
      return suppressed;
    }
    throw error;
  }
}

export async function isEmailSuppressed(userId: string, email: string): Promise<boolean> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return false;
  }

  try {
    const result = await pool.query(
      'SELECT 1 FROM "SuppressionEntry" WHERE "userId" = $1 AND lower(email) = $2 LIMIT 1',
      [userId, normalizeEmail(email)]
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error) {
    if (process.env.NODE_ENV !== "production" && isDatabaseUnavailable(error)) {
      return false;
    }
    throw error;
  }
}

export async function addSuppressionEntry(input: {
  userId: string;
  email: string;
  reason: SuppressionReason;
  source: SuppressionSource;
  campaignId?: string | null;
}): Promise<SuppressionEntry | null> {
  const email = normalizeEmail(input.email);
  const id = randomUUID();
  const now = new Date().toISOString();

  try {
    const result = await pool.query(
      `INSERT INTO "SuppressionEntry" (id, "userId", email, reason, source, "campaignId", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT ("userId", email) DO NOTHING
       RETURNING *`,
      [id, input.userId, email, input.reason, input.source, input.campaignId ?? null, now]
    );

    if (result.rows[0]) {
      return result.rows[0] as SuppressionEntry;
    }

    const existing = await pool.query(
      'SELECT * FROM "SuppressionEntry" WHERE "userId" = $1 AND lower(email) = $2 LIMIT 1',
      [input.userId, email]
    );
    return (existing.rows[0] as SuppressionEntry) || null;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return null;
    }
    throw error;
  }
}

export async function countSuppressionsForUser(userId: string): Promise<number> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return 0;
  }

  try {
    const result = await pool.query(
      'SELECT COUNT(*)::int AS count FROM "SuppressionEntry" WHERE "userId" = $1',
      [userId]
    );
    return Number(result.rows[0]?.count || 0);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return 0;
    }
    throw error;
  }
}

export async function listSuppressionsForUser(userId: string, limit = 100): Promise<SuppressionEntry[]> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return [];
  }

  try {
    const result = await pool.query(
      'SELECT * FROM "SuppressionEntry" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT $2',
      [userId, limit]
    );
    return result.rows as SuppressionEntry[];
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return [];
    }
    throw error;
  }
}

export async function bulkImportSuppressions(
  userId: string,
  emails: string[],
  reason: SuppressionReason = "manual"
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;

  for (const raw of emails) {
    const email = normalizeEmail(raw);
    if (!email.includes("@")) {
      skipped += 1;
      continue;
    }

    const entry = await addSuppressionEntry({
      userId,
      email,
      reason,
      source: "manual_upload"
    });

    if (entry) {
      imported += 1;
    } else {
      skipped += 1;
    }
  }

  return { imported, skipped };
}

export async function createUnsubscribeToken(userId: string, email: string): Promise<string> {
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString();
  const id = randomUUID();
  const normalized = normalizeEmail(email);

  try {
    const existing = await pool.query(
      `SELECT token FROM "UnsubscribeToken"
       WHERE "userId" = $1 AND lower(email) = $2 AND "usedAt" IS NULL AND "expiresAt" > now()
       ORDER BY "createdAt" DESC LIMIT 1`,
      [userId, normalized]
    );

    if (existing.rows[0]?.token) {
      return String(existing.rows[0].token);
    }

    await pool.query(
      `INSERT INTO "UnsubscribeToken" (id, "userId", email, token, "expiresAt", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, userId, normalized, token, expiresAt, new Date().toISOString()]
    );

    return token;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return token;
    }
    throw error;
  }
}

export async function consumeUnsubscribeToken(token: string): Promise<{
  userId: string;
  email: string;
} | null> {
  try {
    const result = await pool.query(
      `SELECT id, "userId", email FROM "UnsubscribeToken"
       WHERE token = $1 AND "usedAt" IS NULL AND "expiresAt" > now()
       LIMIT 1`,
      [token]
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    await pool.query('UPDATE "UnsubscribeToken" SET "usedAt" = $1 WHERE id = $2', [
      new Date().toISOString(),
      row.id
    ]);

    return {
      userId: String(row.userId),
      email: normalizeEmail(String(row.email))
    };
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return null;
    }
    throw error;
  }
}

export async function getOrCreateSenderReputation(userId: string): Promise<SenderReputationRecord | null> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return {
      userId,
      sendingDomain: null,
      softBounceFlags: 0,
      campaignsPausedAt: null,
      campaignsPausedReason: null,
      lastBounceRateCheckAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  try {
    const existing = await pool.query('SELECT * FROM "SenderReputation" WHERE "userId" = $1 LIMIT 1', [userId]);
    if (existing.rows[0]) {
      return existing.rows[0] as SenderReputationRecord;
    }

    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO "SenderReputation" ("userId", "softBounceFlags", "createdAt", "updatedAt")
       VALUES ($1, 0, $2, $2)
       ON CONFLICT ("userId") DO NOTHING`,
      [userId, now]
    );

    const created = await pool.query('SELECT * FROM "SenderReputation" WHERE "userId" = $1 LIMIT 1', [userId]);
    return (created.rows[0] as SenderReputationRecord) || null;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return null;
    }
    throw error;
  }
}

export async function updateSenderReputation(
  userId: string,
  patch: Partial<
    Pick<
      SenderReputationRecord,
      "sendingDomain" | "softBounceFlags" | "campaignsPausedAt" | "campaignsPausedReason" | "lastBounceRateCheckAt"
    >
  >
): Promise<void> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let index = 1;

  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      fields.push(`"${key}" = $${index}`);
      values.push(value);
      index += 1;
    }
  }

  if (fields.length === 0) {
    return;
  }

  fields.push(`"updatedAt" = $${index}`);
  values.push(new Date().toISOString());
  index += 1;
  values.push(userId);

  try {
    await pool.query(
      `UPDATE "SenderReputation" SET ${fields.join(", ")} WHERE "userId" = $${index}`,
      values
    );
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return;
    }
    throw error;
  }
}

export async function updateEmailLogDelivery(
  logId: string,
  input: {
    deliveryStatus: DeliveryStatus;
    bounceType?: string | null;
    deliveryReason?: string | null;
  }
): Promise<void> {
  try {
    await pool.query(
      `UPDATE "EmailLog"
       SET "deliveryStatus" = $1, "bounceType" = $2, "deliveryReason" = $3, "updatedAt" = $4
       WHERE id = $5`,
      [
        input.deliveryStatus,
        input.bounceType ?? null,
        input.deliveryReason ?? null,
        new Date().toISOString(),
        logId
      ]
    );
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return;
    }
    throw error;
  }
}

export async function findEmailLogByProviderId(providerId: string) {
  try {
    const result = await pool.query(
      'SELECT * FROM "EmailLog" WHERE "providerId" = $1 ORDER BY "createdAt" DESC LIMIT 1',
      [providerId]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return null;
    }
    throw error;
  }
}

export async function findEmailLogByRecipientEmail(userId: string, email: string) {
  try {
    const result = await pool.query(
      `SELECT * FROM "EmailLog"
       WHERE "userId" = $1 AND lower("toEmail") = $2
       ORDER BY "createdAt" DESC LIMIT 1`,
      [userId, normalizeEmail(email)]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return null;
    }
    throw error;
  }
}

export async function getDeliveryMetricsSince(userId: string, since: Date) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return {
      sent: 0,
      bounced: 0,
      complained: 0,
      delivered: 0
    };
  }

  try {
    const result = await pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent,
        COUNT(*) FILTER (WHERE "deliveryStatus" = 'bounced' OR (status = 'FAILED' AND "deliveryStatus" = 'sent'))::int AS bounced,
        COUNT(*) FILTER (WHERE "deliveryStatus" = 'complained')::int AS complained,
        COUNT(*) FILTER (WHERE "deliveryStatus" = 'delivered')::int AS delivered
       FROM "EmailLog"
       WHERE "userId" = $1 AND "createdAt" >= $2`,
      [userId, since.toISOString()]
    );

    const row = result.rows[0] || {};
    return {
      sent: Number(row.sent || 0),
      bounced: Number(row.bounced || 0),
      complained: Number(row.complained || 0),
      delivered: Number(row.delivered || 0)
    };
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return { sent: 0, bounced: 0, complained: 0, delivered: 0 };
    }
    throw error;
  }
}

export async function getUserAccountAgeDays(userId: string): Promise<number> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return 30;
  }

  try {
    const result = await pool.query('SELECT "createdAt" FROM "User" WHERE id = $1 LIMIT 1', [userId]);
    const createdAt = result.rows[0]?.createdAt;
    if (!createdAt) {
      return 0;
    }
    const created = new Date(createdAt);
    return Math.max(0, Math.floor((Date.now() - created.getTime()) / (1000 * 60 * 60 * 24)));
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return 0;
    }
    throw error;
  }
}

export async function pauseCampaign(campaignId: string, reason: string): Promise<void> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return;
  }

  try {
    await pool.query(
      `UPDATE "Campaign" SET status = 'FAILED', "updatedAt" = $1 WHERE id = $2 AND status IN ('RUNNING', 'SCHEDULED')`,
      [new Date().toISOString(), campaignId]
    );
    await pool.query(
      `UPDATE "EmailJob" SET status = 'CANCELED', error = $1, "updatedAt" = $2
       WHERE "campaignId" = $3 AND status IN ('PENDING', 'PROCESSING')`,
      [reason, new Date().toISOString(), campaignId]
    );
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return;
    }
    throw error;
  }
}

export async function getRunningCampaignIdsForUser(userId: string): Promise<string[]> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return [];
  }

  try {
    const result = await pool.query(
      `SELECT id FROM "Campaign" WHERE "userId" = $1 AND status IN ('RUNNING', 'SCHEDULED')`,
      [userId]
    );
    return result.rows.map((row) => String(row.id));
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return [];
    }
    throw error;
  }
}

export type DailyDeliveryMetric = {
  date: string;
  label: string;
  sent: number;
  bounced: number;
};

export async function get7DayDeliveryTrends(userId: string): Promise<DailyDeliveryMetric[]> {
  const days: DailyDeliveryMetric[] = [];
  const now = new Date();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const dateStr = d.toISOString().slice(0, 10);
    days.push({
      date: dateStr,
      label: i === 0 ? "Today" : `D-${i}`,
      sent: 0,
      bounced: 0
    });
  }

  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const { getLocalUserEmailLogs } = await import("@/lib/local-store");
    const logs = await getLocalUserEmailLogs(userId);
    for (const log of logs) {
      const logDate = new Date(log.createdAt).toISOString().slice(0, 10);
      const match = days.find((d) => d.date === logDate);
      if (match) {
        if (log.status === "SENT") match.sent++;
        if (log.status === "FAILED") match.bounced++;
      }
    }
    return days;
  }

  try {
    const result = await pool.query(
      `SELECT
        to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent,
        COUNT(*) FILTER (WHERE "deliveryStatus" = 'bounced' OR (status = 'FAILED' AND "deliveryStatus" = 'sent'))::int AS bounced
       FROM "EmailLog"
       WHERE "userId" = $1 AND "createdAt" >= $2
       GROUP BY 1
       ORDER BY 1 ASC`,
      [userId, since.toISOString()]
    );

    for (const row of result.rows) {
      const match = days.find((d) => d.date === row.day);
      if (match) {
        match.sent = Number(row.sent || 0);
        match.bounced = Number(row.bounced || 0);
      }
    }
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  return days;
}

