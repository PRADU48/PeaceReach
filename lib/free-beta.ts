import { pool } from "@/lib/db";
import { getRuntimeEnv } from "@/lib/env";
import { writeAdminAuditLog } from "@/lib/rbac";
import { logger } from "@/lib/logger";
import { isPrivilegedDevEmail } from "@/lib/dev-access";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

export type FreeBetaConfig = {
  enabled: boolean;
  publicMaxUsers: number;
  founderReservedSeats: number;
  totalMaxUsers: number;
  durationDays: number;
  defaultPlan: "lite" | "starter";
  founderEmails: string[];
  dailySendCap: number;
};

export function isFreeBetaEnabled(): boolean {
  return getRuntimeEnv().FREE_BETA_ENABLED === "true";
}

export function getFreeBetaConfig(): FreeBetaConfig {
  const env = getRuntimeEnv();
  const founderEmailsStr = env.FOUNDER_EMAILS || "";
  const founderEmails = founderEmailsStr
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return {
    enabled: env.FREE_BETA_ENABLED === "true",
    publicMaxUsers: env.FREE_BETA_PUBLIC_MAX_USERS,
    founderReservedSeats: env.FREE_BETA_FOUNDER_RESERVED_SEATS,
    totalMaxUsers: env.FREE_BETA_TOTAL_MAX_USERS,
    durationDays: env.FREE_BETA_DURATION_DAYS,
    defaultPlan: env.FREE_BETA_DEFAULT_PLAN as "lite" | "starter",
    founderEmails,
    dailySendCap: env.FREE_BETA_DAILY_SEND_CAP,
  };
}

export function isFounderEmail(email: string): boolean {
  if (isPrivilegedDevEmail(email)) {
    return true;
  }
  const env = getRuntimeEnv();
  const normalizedEmail = email.trim().toLowerCase();
  
  // Use FOUNDER_EMAILS first
  const founderEmailsStr = env.FOUNDER_EMAILS;
  if (founderEmailsStr !== undefined && founderEmailsStr !== null && founderEmailsStr !== "") {
    const list = founderEmailsStr.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    return list.includes(normalizedEmail);
  }
  
  // Fallback to ADMIN_EMAILS only if FOUNDER_EMAILS is missing
  const adminEmailsStr = env.ADMIN_EMAILS;
  if (adminEmailsStr) {
    const list = adminEmailsStr.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    return list.includes(normalizedEmail);
  }
  
  return false;
}

export function computeFreeBetaExpiry(grantedAt: Date = new Date()): Date {
  const config = getFreeBetaConfig();
  const expiry = new Date(grantedAt);
  expiry.setDate(expiry.getDate() + config.durationDays);
  return expiry;
}

export function getFreeBetaDailySendCap(planType: "lite" | "starter"): number {
  const config = getFreeBetaConfig();
  const planCap = planType === "lite" ? 50 : 250;
  return Math.min(config.dailySendCap, planCap);
}

export function getFreeBetaSeatType(email: string): "founder" | "public" {
  return isFounderEmail(email) ? "founder" : "public";
}

export interface FreeBetaAccessRecord {
  id: string;
  user_id: string;
  workspace_id: string;
  plan_type: "lite" | "starter";
  status: "accepted" | "waitlisted" | "rejected" | "cancelled";
  accepted_at: string | null;
  waitlisted_at: string | null;
  seat_type: "public" | "founder";
  granted_plan: "lite" | "starter";
  expires_at: string | null;
  source: string;
  revoked_at: string | null;
  revoke_reason: string | null;
}

export async function getFreeBetaAccessForUser(userId: string): Promise<FreeBetaAccessRecord | null> {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return null;
  }

  try {
    const res = await pool.query(
      `SELECT id, user_id, workspace_id, plan_type, status, accepted_at, waitlisted_at,
              seat_type, granted_plan, expires_at, source, revoked_at, revoke_reason
       FROM beta_access
       WHERE user_id = text_to_uuid($1) LIMIT 1`,
      [userId]
    );
    const record = (res.rows[0] as FreeBetaAccessRecord) || null;
    if (record && record.source === "free_beta_6_months") {
      record.plan_type = "lite";
      record.granted_plan = "lite";
    }
    return record;
  } catch (error) {
    logger.error("free_beta.get_access_failed", { userId, error });
    return null;
  }
}

export async function hasActiveFreeBetaAccess(userId: string): Promise<boolean> {
  if (!isFreeBetaEnabled()) return false;
  const record = await getFreeBetaAccessForUser(userId);
  if (!record) return false;
  if (record.source !== "free_beta_6_months") return false;
  if (record.status !== "accepted") return false;
  if (record.revoked_at) return false;
  if (record.expires_at && new Date(record.expires_at) <= new Date()) return false;
  return true;
}

export type FreeBetaAccessResult = {
  status: "accepted" | "waitlisted" | "already_exists";
  plan_type: "lite" | "starter";
  seat_type: "public" | "founder";
  public_count: number;
  founder_count: number;
  total_count: number;
  already_exists: boolean;
};

export async function requestFreeBetaAccess(input: {
  userId: string;
  workspaceId: string;
  email: string;
}): Promise<FreeBetaAccessResult> {
  const config = getFreeBetaConfig();
  if (!config.enabled) {
    throw new Error("Free Beta mode is not currently enabled.");
  }

  const seatType = getFreeBetaSeatType(input.email);
  const expiresAt = computeFreeBetaExpiry();
  const grantedPlan = "lite"; // Free Beta is Lite-only during launch

  const res = await pool.query(
    `SELECT request_free_beta_access(text_to_uuid($1), text_to_uuid($2), $3::text, $4::text, $5::timestamptz, $6::int, $7::int, $8::int)`,
    [
      input.userId,
      input.workspaceId,
      seatType,
      grantedPlan,
      expiresAt,
      config.publicMaxUsers,
      config.founderReservedSeats,
      config.totalMaxUsers
    ]
  );

  const result = res.rows[0]?.request_free_beta_access as FreeBetaAccessResult;
  if (!result) {
    throw new Error("request_free_beta_access RPC returned no result");
  }

  if (result.status === "accepted" && !result.already_exists) {
    await writeAdminAuditLog({
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: "free_beta.access.granted",
      entityType: "beta_access",
      entityId: input.userId,
      metadata: {
        seatType,
        grantedPlan,
        expiresAt: expiresAt.toISOString(),
      }
    });
  }

  return result;
}

export type FreeBetaCapacity = {
  currentPublic: number;
  maxPublic: number;
  currentFounder: number;
  maxFounder: number;
  currentTotal: number;
  maxTotal: number;
};

export async function getFreeBetaCapacity(): Promise<FreeBetaCapacity> {
  const config = getFreeBetaConfig();

  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return {
      currentPublic: 0,
      maxPublic: config.publicMaxUsers,
      currentFounder: 0,
      maxFounder: config.founderReservedSeats,
      currentTotal: 0,
      maxTotal: config.totalMaxUsers,
    };
  }

  try {
    const res = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN seat_type = 'public' THEN 1 ELSE 0 END), 0)::int as public_count,
        COALESCE(SUM(CASE WHEN seat_type = 'founder' THEN 1 ELSE 0 END), 0)::int as founder_count
      FROM beta_access
      WHERE source = 'free_beta_6_months' AND status = 'accepted'
        AND (expires_at IS NULL OR expires_at > now()) AND revoked_at IS NULL
    `);

    const public_count = res.rows[0]?.public_count ?? 0;
    const founder_count = res.rows[0]?.founder_count ?? 0;

    return {
      currentPublic: public_count,
      maxPublic: config.publicMaxUsers,
      currentFounder: founder_count,
      maxFounder: config.founderReservedSeats,
      currentTotal: public_count + founder_count,
      maxTotal: config.totalMaxUsers
    };
  } catch (error) {
    logger.warn("free_beta.get_capacity_failed", { error });
    return {
      currentPublic: 0,
      maxPublic: config.publicMaxUsers,
      currentFounder: 0,
      maxFounder: config.founderReservedSeats,
      currentTotal: 0,
      maxTotal: config.totalMaxUsers
    };
  }
}

export async function approveFreeBetaAccess(
  userId: string,
  actorUserId: string
): Promise<void> {
  const record = await getFreeBetaAccessForUser(userId);
  if (!record || record.source !== "free_beta_6_months") {
    throw new Error("User does not have a free beta access record.");
  }

  const expiresAt = computeFreeBetaExpiry();

  await pool.query(
    `UPDATE beta_access
     SET status = 'accepted',
         accepted_at = now(),
         expires_at = $2,
         revoked_at = null,
         revoke_reason = null
     WHERE user_id = text_to_uuid($1) AND source = 'free_beta_6_months'`,
    [userId, expiresAt]
  );

  await writeAdminAuditLog({
    actorUserId,
    targetUserId: userId,
    action: "free_beta.access.approved",
    entityType: "beta_access",
    entityId: record.id,
    metadata: { approvedPlan: record.granted_plan, expiresAt: expiresAt.toISOString() }
  });
}

export async function revokeFreeBetaAccess(
  userId: string,
  actorUserId: string,
  reason: string
): Promise<void> {
  const record = await getFreeBetaAccessForUser(userId);
  if (!record || record.source !== "free_beta_6_months") {
    throw new Error("User does not have an active free beta access record.");
  }

  await pool.query(
    `UPDATE beta_access
     SET status = 'cancelled',
         revoked_at = now(),
         revoke_reason = $2
     WHERE user_id = text_to_uuid($1) AND source = 'free_beta_6_months'`,
    [userId, reason]
  );

  await writeAdminAuditLog({
    actorUserId,
    targetUserId: userId,
    action: "free_beta.access.revoked",
    entityType: "beta_access",
    entityId: record.id,
    metadata: { reason }
  });
}

export async function extendFreeBetaAccess(
  userId: string,
  actorUserId: string,
  days: number
): Promise<void> {
  const record = await getFreeBetaAccessForUser(userId);
  if (!record || record.source !== "free_beta_6_months") {
    throw new Error("User does not have a free beta access record.");
  }

  // Calculate new expires_at: add days to current expires_at if it's in the future, otherwise add to now
  const currentExpires = record.expires_at ? new Date(record.expires_at) : new Date();
  const baseDate = currentExpires > new Date() ? currentExpires : new Date();
  const newExpiresAt = new Date(baseDate);
  newExpiresAt.setDate(newExpiresAt.getDate() + days);

  await pool.query(
    `UPDATE beta_access
     SET expires_at = $2,
         status = 'accepted',
         revoked_at = null,
         revoke_reason = null
     WHERE user_id = text_to_uuid($1) AND source = 'free_beta_6_months'`,
    [userId, newExpiresAt]
  );

  await writeAdminAuditLog({
    actorUserId,
    targetUserId: userId,
    action: "free_beta.access.extended",
    entityType: "beta_access",
    entityId: record.id,
    metadata: { extendedDays: days, newExpiresAt: newExpiresAt.toISOString() }
  });
}

export async function upgradeFreeBetaPlan(
  userId: string,
  actorUserId: string,
  newPlan: "lite" | "starter"
): Promise<void> {
  if (newPlan === "starter") {
    throw new Error("FREE_BETA_LITE_ONLY");
  }

  const record = await getFreeBetaAccessForUser(userId);
  if (!record || record.source !== "free_beta_6_months") {
    throw new Error("User does not have a free beta access record.");
  }

  if (newPlan !== "lite") {
    throw new Error(`Invalid plan type: ${newPlan}`);
  }

  await pool.query(
    `UPDATE beta_access
     SET plan_type = $2,
         granted_plan = $2
     WHERE user_id = text_to_uuid($1) AND source = 'free_beta_6_months'`,
    [userId, newPlan]
  );

  await writeAdminAuditLog({
    actorUserId,
    targetUserId: userId,
    action: "free_beta.access.upgraded",
    entityType: "beta_access",
    entityId: record.id,
    metadata: { oldPlan: record.granted_plan, newPlan }
  });
}

export async function expireFreeBetaAccessBatch(): Promise<number> {
  const res = await pool.query(
    `UPDATE beta_access
     SET status = 'cancelled',
         revoked_at = now(),
         revoke_reason = 'Expired'
     WHERE source = 'free_beta_6_months' AND status = 'accepted' AND expires_at <= now()
     RETURNING user_id, id`
  );

  const expiredCount = res.rowCount ?? 0;
  if (expiredCount > 0) {
    logger.info("free_beta.batch_expired", { count: expiredCount });
    
    // Write a system-level audit log entry
    await writeAdminAuditLog({
      actorUserId: "00000000-0000-0000-0000-000000000000", // System UUID
      action: "free_beta.batch_expire",
      entityType: "free_beta_batch",
      metadata: {
        expiredCount,
        userIds: res.rows.map((r) => r.user_id)
      }
    });
  }

  return expiredCount;
}

export async function canCreatePublicAccountForFreeBeta(email: string): Promise<{ allowed: boolean; reason?: string }> {
  if (!isFreeBetaEnabled()) {
    return { allowed: true };
  }

  const seatType = getFreeBetaSeatType(email);
  const capacity = await getFreeBetaCapacity();

  if (seatType === "founder") {
    if (capacity.currentFounder < capacity.maxFounder) {
      return { allowed: true };
    }
  }

  if (capacity.currentPublic < capacity.maxPublic) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: "Free Beta is currently full. Join the waitlist or contact support."
  };
}

export async function canLoginUnderLaunchCapacity(user: {
  id: string;
  email: string;
  currentPlanId: string | null;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: Date | string | null;
}): Promise<{ allowed: boolean; reason?: string }> {
  if (!isFreeBetaEnabled()) {
    return { allowed: true };
  }

  // 1. Founder/admin email bypass: always allowed to login if account exists
  if (isFounderEmail(user.email)) {
    return { allowed: true };
  }

  // 2. Active paid subscription: always allowed to login
  const { hasActiveSubscription, isSubscriptionExpired } = await import("./plan-limits");
  const { isPlanAccessibleInSaas } = await import("./plan-availability");

  const hasPaid =
    hasActiveSubscription(user.subscriptionStatus) &&
    !isSubscriptionExpired(user.subscriptionExpiresAt) &&
    isPlanAccessibleInSaas(user.currentPlanId);

  if (hasPaid) {
    return { allowed: true };
  }

  // 3. Active Free Beta: always allowed to login
  const hasFreeBeta = await hasActiveFreeBetaAccess(user.id);
  if (hasFreeBeta) {
    return { allowed: true };
  }

  // 4. No active paid or free beta: check if public seats are not full
  const capacity = await getFreeBetaCapacity();
  if (capacity.currentPublic < capacity.maxPublic) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: "Free Beta capacity is full. Your account does not currently have access."
  };
}

