import { requireAdminForRoute, ok } from "@/lib/admin-api";

export async function GET() {
  const access = await requireAdminForRoute();
  if (!access.ok) {
    return access.response;
  }

  return ok({
    admin: access.user.email,
    role: access.user.role,
    routes: [
      "/api/admin/overview",
      "/api/admin/system",
      "/api/admin/queue",
      "/api/admin/billing",
      "/api/admin/cron",
      "/api/admin/compliance/search",
      "/api/admin/compliance/action",
      "/api/admin/audit"
    ]
  });
}
