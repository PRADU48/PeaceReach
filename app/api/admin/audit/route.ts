import { z } from "zod";
import { pool } from "@/lib/db";
import { fail, ok, requireAdminForRoute } from "@/lib/admin-api";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(120).optional(),
  actor: z.string().trim().max(120).optional(),
  target: z.string().trim().max(200).optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional()
});

export async function GET(request: Request) {
  const access = await requireAdminForRoute();
  if (!access.ok) return access.response;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    page: url.searchParams.get("page") ?? 1,
    pageSize: url.searchParams.get("pageSize") ?? 25,
    action: url.searchParams.get("action") ?? undefined,
    actor: url.searchParams.get("actor") ?? undefined,
    target: url.searchParams.get("target") ?? undefined,
    startDate: url.searchParams.get("startDate") ?? undefined,
    endDate: url.searchParams.get("endDate") ?? undefined
  });

  if (!parsed.success) {
    return fail("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid query params", 400);
  }

  const { page, pageSize, action, actor, target, startDate, endDate } = parsed.data;
  const filters: string[] = [];
  const values: unknown[] = [];

  if (action) {
    values.push(action);
    filters.push(`l.action = $${values.length}`);
  }
  if (actor) {
    values.push(`%${actor.toLowerCase()}%`);
    filters.push(`LOWER(COALESCE(u.email, '')) LIKE $${values.length}`);
  }
  if (target) {
    values.push(`%${target.toLowerCase()}%`);
    filters.push(`LOWER(COALESCE(l."entityId", '')) LIKE $${values.length}`);
  }
  if (startDate) {
    values.push(startDate);
    filters.push(`l."createdAt" >= $${values.length}::timestamptz`);
  }
  if (endDate) {
    values.push(endDate);
    filters.push(`l."createdAt" <= $${values.length}::timestamptz`);
  }

  const where = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
  values.push(pageSize);
  values.push((page - 1) * pageSize);

  const rows = await pool.query(
    `SELECT l.id, l.action, l."entityType", l."entityId", l.metadata, l."createdAt", u.email AS actor_email
     FROM "AdminAuditLog" l
     LEFT JOIN "User" u ON u.id = l."actorUserId"
     ${where}
     ORDER BY l."createdAt" DESC
     LIMIT $${values.length - 1}
     OFFSET $${values.length}`,
    values
  );

  return ok({
    page,
    pageSize,
    items: rows.rows.map((row) => ({
      id: row.id,
      actor: row.actor_email ?? "unknown",
      action: row.action,
      targetType: row.entityType,
      targetId: row.entityId,
      metadata: row.metadata ?? {},
      timestamp: row.createdAt
    }))
  });
}
