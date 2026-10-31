import { z } from "zod";
import { pool } from "@/lib/db";
import {
  requireAdminForRoute,
  parseJsonBody,
  auditAdminAction,
  ok,
  fail,
} from "@/lib/admin-api";
import {
  approveFreeBetaAccess,
  revokeFreeBetaAccess,
  extendFreeBetaAccess,
  upgradeFreeBetaPlan,
  getFreeBetaCapacity,
} from "@/lib/free-beta";
import { enforceCsrfProtection } from "@/lib/security";
import { logger } from "@/lib/logger";

const mutationSchema = z.object({
  action: z.enum(["approve", "revoke", "extend", "upgrade"]),
  userId: z.string().uuid(),
  confirm: z.literal(true),
  reason: z.string().optional(),
  days: z.number().int().min(1).optional(),
  plan: z.enum(["lite", "starter"]).optional(),
});

export async function GET(_request: Request) {
  try {
    const adminCheck = await requireAdminForRoute();
    if (!adminCheck.ok) {
      return adminCheck.response;
    }

    // Fetch capacity
    const capacity = await getFreeBetaCapacity();

    // Fetch all users in free beta
    const usersRes = await pool.query(`
      SELECT ba.id, ba.user_id, u.email, ba.plan_type, ba.status, 
             ba.accepted_at, ba.expires_at, ba.seat_type, ba.granted_plan, 
             ba.revoked_at, ba.revoke_reason
      FROM beta_access ba
      JOIN users u ON ba.user_id = u.id
      WHERE ba.source = 'free_beta_6_months'
      ORDER BY ba.created_at DESC
    `);

    return ok({
      capacity,
      users: usersRes.rows,
    });
  } catch (error: any) {
    logger.error("free_beta.admin_get_failed", { error });
    return fail("INTERNAL_ERROR", "Failed to retrieve free beta info", 500);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  try {
    const adminCheck = await requireAdminForRoute();
    if (!adminCheck.ok) {
      return adminCheck.response;
    }
    const admin = adminCheck.user;

    const parsed = await parseJsonBody(request, mutationSchema);
    if (!parsed.ok) {
      return parsed.response;
    }

    const { action, userId, reason, days, plan } = parsed.data;

    if (action === "approve") {
      await approveFreeBetaAccess(userId, admin.id);
      await auditAdminAction({
        request,
        actor: admin,
        action: "free_beta.approve",
        entityType: "beta_access",
        entityId: userId,
        targetUserId: userId,
      });
    } else if (action === "revoke") {
      if (!reason || reason.trim() === "") {
        return fail("VALIDATION_ERROR", "A reason is required to revoke free beta access", 400);
      }
      await revokeFreeBetaAccess(userId, admin.id, reason);
      await auditAdminAction({
        request,
        actor: admin,
        action: "free_beta.revoke",
        entityType: "beta_access",
        entityId: userId,
        targetUserId: userId,
        metadata: { reason },
      });
    } else if (action === "extend") {
      if (!days || days < 1) {
        return fail("VALIDATION_ERROR", "Number of days is required to extend free beta access", 400);
      }
      await extendFreeBetaAccess(userId, admin.id, days);
      await auditAdminAction({
        request,
        actor: admin,
        action: "free_beta.extend",
        entityType: "beta_access",
        entityId: userId,
        targetUserId: userId,
        metadata: { days },
      });
    } else if (action === "upgrade") {
      if (!plan) {
        return fail("VALIDATION_ERROR", "A plan type is required to upgrade free beta access", 400);
      }
      if (plan === "starter") {
        return fail("FREE_BETA_LITE_ONLY", "Free Beta is Lite-only during launch.", 400);
      }
      await upgradeFreeBetaPlan(userId, admin.id, plan);
      await auditAdminAction({
        request,
        actor: admin,
        action: "free_beta.upgrade",
        entityType: "beta_access",
        entityId: userId,
        targetUserId: userId,
        metadata: { plan },
      });
    }

    return ok({ success: true });
  } catch (error: any) {
    logger.error("free_beta.admin_post_failed", { error });
    return fail("INTERNAL_ERROR", "Mutation failed", 500);
  }
}
