import { withApiErrorHandling } from "@/lib/error-core";
import { z } from "zod";
// Templates: Email template management
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import {
  createTemplateForUser,
  deleteTemplateForUser,
  listTemplatesByUserId
} from "@/lib/local-store";
import { enforceCsrfProtection } from "@/lib/security";
import { getPlanById } from "@/lib/plan-limits";

const templateSchema = z.object({
  name: z.string().min(2).max(80),
  subject: z.string().min(3).max(160),
  message: z.string().min(10).max(6000)
});

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const plan = getPlanById(user.currentPlanId);
  if (!plan || plan.id === "lite") {
    return NextResponse.json(
      { error: "Campaign templates are not included in the Lite plan. Upgrade to Starter." },
      { status: 403 }
    );
  }

  const templates = await listTemplatesByUserId(user.id);

  return NextResponse.json({ templates });
}

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const plan = getPlanById(user.currentPlanId);
  if (!plan || plan.id === "lite") {
    return NextResponse.json(
      { error: "Campaign templates are not included in the Lite plan. Upgrade to Starter." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = templateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid template" }, { status: 400 });
    }

    const template = await createTemplateForUser(user.id, parsed.data);

    return NextResponse.json({ template }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create template";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

const DELETEHandler = async function DELETE(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const plan = getPlanById(user.currentPlanId);
  if (!plan || plan.id === "lite") {
    return NextResponse.json(
      { error: "Campaign templates are not included in the Lite plan. Upgrade to Starter." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Template id is required" }, { status: 400 });
  }

  const result = await deleteTemplateForUser(user.id, id);
  if (!result.deleted && result.reason === "not_found") {
    return NextResponse.json({ error: "Template not found" }, { status: 404 });
  }
  if (!result.deleted && result.reason === "default") {
    return NextResponse.json({ error: "Default templates cannot be deleted" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export const GET = withApiErrorHandling(GETHandler);
export const POST = withApiErrorHandling(POSTHandler);
export const DELETE = withApiErrorHandling(DELETEHandler);
