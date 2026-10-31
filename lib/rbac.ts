import { pool } from "@/lib/db";
import { createBillingEntityId } from "@/lib/billing/ids";
import { USER_ROLES, type UserRole } from "@/lib/billing/constants";
import { invalidateUserSessions } from "@/lib/auth-session-store";

const PERMISSIONS = {
  "admin:metrics:read": [USER_ROLES.SUPER_ADMIN, USER_ROLES.ADMIN, USER_ROLES.SUPPORT],
  "admin:users:read": [USER_ROLES.SUPER_ADMIN, USER_ROLES.ADMIN, USER_ROLES.SUPPORT],
  "admin:billing:write": [USER_ROLES.SUPER_ADMIN, USER_ROLES.ADMIN],
  "admin:roles:write": [USER_ROLES.SUPER_ADMIN]
} as const;

export type Permission = keyof typeof PERMISSIONS;

export function hasPermission(role: UserRole, permission: Permission) {
  return PERMISSIONS[permission].includes(role as never);
}

export async function listUserRoles(userId: string): Promise<UserRole[]> {
  if (process.env.NODE_ENV !== "production") {
    if (userId === "dev-user-001" || userId === "admin-user-001") {
      return [USER_ROLES.SUPER_ADMIN];
    }
  }

  try {
    const result = await pool.query<{ role: string }>(
      'SELECT role FROM "UserRole" WHERE "userId" = $1 ORDER BY "createdAt" ASC',
      [userId]
    );

    if (result.rows.length === 0) {
      return [USER_ROLES.USER];
    }

    return result.rows.map((row) => row.role as UserRole);
  } catch (_error) {
    return [USER_ROLES.USER];
  }
}

export async function getHighestUserRole(userId: string): Promise<UserRole> {
  const roles = await listUserRoles(userId);
  if (roles.includes(USER_ROLES.SUPER_ADMIN)) return USER_ROLES.SUPER_ADMIN;
  if (roles.includes(USER_ROLES.ADMIN)) return USER_ROLES.ADMIN;
  if (roles.includes(USER_ROLES.SUPPORT)) return USER_ROLES.SUPPORT;
  return USER_ROLES.USER;
}

export async function requirePermission(userId: string, permission: Permission) {
  const role = await getHighestUserRole(userId);
  if (!hasPermission(role, permission)) {
    throw new Error(`FORBIDDEN:${permission}`);
  }
  return role;
}

export async function writeAdminAuditLog(input: {
  actorUserId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  targetUserId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  await pool.query(
    `INSERT INTO "AdminAuditLog" (
      id, "actorUserId", "targetUserId", action, "entityType", "entityId", metadata, "requestId", "createdAt"
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, NOW())`,
    [
      createBillingEntityId("audit"),
      input.actorUserId,
      input.targetUserId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.requestId ?? null
    ]
  );
}

export async function grantUserRole(input: {
  actorUserId: string;
  targetUserId: string;
  role: UserRole;
  requestId?: string | null;
}) {
  await pool.query(
    `INSERT INTO "UserRole" (id, "userId", role, "grantedByUserId", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, NOW(), NOW())
      ON CONFLICT ("userId", role)
      DO UPDATE SET "updatedAt" = NOW()`,
    [createBillingEntityId("audit"), input.targetUserId, input.role, input.actorUserId]
  );

  await invalidateUserSessions(input.targetUserId, "rbac_role_granted", {
    requestId: input.requestId ?? null
  });

  await writeAdminAuditLog({
    actorUserId: input.actorUserId,
    targetUserId: input.targetUserId,
    action: "rbac.role.granted",
    entityType: "user_role",
    entityId: input.role,
    requestId: input.requestId ?? null,
    metadata: { role: input.role }
  });
}

export async function revokeUserRole(input: {
  actorUserId: string;
  targetUserId: string;
  role: UserRole;
  requestId?: string | null;
}) {
  await pool.query(`DELETE FROM "UserRole" WHERE "userId" = $1 AND role = $2`, [input.targetUserId, input.role]);

  await invalidateUserSessions(input.targetUserId, "rbac_role_revoked", {
    requestId: input.requestId ?? null
  });

  await writeAdminAuditLog({
    actorUserId: input.actorUserId,
    targetUserId: input.targetUserId,
    action: "rbac.role.revoked",
    entityType: "user_role",
    entityId: input.role,
    requestId: input.requestId ?? null,
    metadata: { role: input.role }
  });
}
