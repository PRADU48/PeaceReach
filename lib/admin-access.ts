import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { getHighestUserRole } from "@/lib/rbac";
import { USER_ROLES } from "@/lib/billing/constants";

export type AdminActor = CurrentUser & {
  role: string;
  isSuperAdmin: boolean;
};

function getAllowedAdminEmails(): string[] {
  const emailsStr = process.env.ADMIN_EMAILS || "admin@example.com";
  return emailsStr
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAllowedAdminEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  return getAllowedAdminEmails().includes(normalized);
}

async function resolveAdminActor() {
  const user = await getCurrentUser();
  if (!user) {
    return null;
  }

  const role = await getHighestUserRole(user.id);
  const isRoleAdmin = role === USER_ROLES.SUPER_ADMIN || role === USER_ROLES.ADMIN;
  const isEmailAdmin = isAllowedAdminEmail(user.email);

  if (!isRoleAdmin && !isEmailAdmin) {
    return null;
  }

  return {
    ...user,
    role,
    isSuperAdmin: role === USER_ROLES.SUPER_ADMIN
  } satisfies AdminActor;
}

export async function requireAdminPageUser() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const actor = await resolveAdminActor();
  if (!actor) {
    redirect("/dashboard");
  }

  return actor;
}

export async function requireAdminApiUser() {
  const actor = await resolveAdminActor();
  if (!actor) {
    const user = await getCurrentUser();
    if (!user) {
      return {
        ok: false as const,
        response: NextResponse.json(
          {
            ok: false,
            error: { code: "UNAUTHORIZED", message: "Authentication required" }
          },
          { status: 401 }
        )
      };
    }

    return {
      ok: false as const,
      response: NextResponse.json(
        {
          ok: false,
          error: { code: "FORBIDDEN", message: "Admin access required" }
        },
        { status: 403 }
      )
    };
  }

  return { ok: true as const, user: actor };
}

export async function requireSuperAdminApiUser() {
  const access = await requireAdminApiUser();
  if (!access.ok) {
    return access;
  }

  if (!access.user.isSuperAdmin) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          ok: false,
          error: { code: "FORBIDDEN", message: "Super admin access required" }
        },
        { status: 403 }
      )
    };
  }

  return access;
}
