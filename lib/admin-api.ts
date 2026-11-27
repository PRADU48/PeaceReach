import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiUser, type AdminActor } from "@/lib/admin-access";
import { writeAdminAuditLog } from "@/lib/rbac";
import { getRequestContext } from "@/lib/request-context";
import { enforceCsrfProtection } from "@/lib/security";

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(code: string, message: string, status = 400) {
  const isInternal = status >= 500;
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: isInternal ? "INTERNAL_SERVER_ERROR" : code,
        category: isInternal ? "system" : "validation",
        severity: isInternal ? "critical" : "warning",
        message: isInternal ? "Something went wrong. Please try again." : message,
        retryable: false,
        requestId: crypto.randomUUID()
      }
    },
    { status }
  );
}

export async function requireAdminForRoute(request?: Request) {
  if (request) {
    const csrfError = enforceCsrfProtection(request, { responseType: "fail" });
    if (csrfError) {
      return { ok: false as const, response: csrfError };
    }
  }
  return requireAdminApiUser();
}

export async function parseJsonBody<T extends z.ZodTypeAny>(request: Request, schema: T) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false as const, response: fail("INVALID_JSON", "Request body must be valid JSON", 400) };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false as const,
      response: fail("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid request payload", 400)
    };
  }

  return { ok: true as const, data: parsed.data };
}

export async function auditAdminAction(input: {
  request: Request;
  actor: AdminActor;
  action: string;
  entityType: string;
  entityId?: string | null;
  targetUserId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const context = getRequestContext(input.request);
  const userAgent = input.request.headers.get("user-agent") ?? null;
  const forwardedFor = input.request.headers.get("x-forwarded-for") ?? null;

  await writeAdminAuditLog({
    actorUserId: input.actor.id,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    targetUserId: input.targetUserId ?? null,
    requestId: context.requestId,
    metadata: {
      actorEmail: input.actor.email,
      actorRole: input.actor.role,
      ip: forwardedFor,
      userAgent,
      ...input.metadata
    }
  });
}
