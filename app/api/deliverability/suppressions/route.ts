import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAccess } from "@/lib/api-access";
import { bulkImportSuppressions, listSuppressionsForUser } from "@/lib/deliverability-store";
import { enforceCsrfProtection } from "@/lib/security";

const uploadSchema = z.object({
  emails: z.array(z.string().email()).min(1).max(5000)
});

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({ request, requireLegal: true, requirePlan: true });
  if (!access.ok) {
    return access.response;
  }

  const entries = await listSuppressionsForUser(access.user.id, 200);
  return NextResponse.json({ entries });
}

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({ request, requireLegal: true, requirePlan: true });
  if (!access.ok) {
    return access.response;
  }

  const body = await request.json().catch(() => null);
  const parsed = uploadSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Provide an emails array (max 5000 valid addresses)." }, { status: 400 });
  }

  const result = await bulkImportSuppressions(access.user.id, parsed.data.emails, "manual");
  return NextResponse.json({ ok: true, ...result });
}

export const GET = withApiErrorHandling(GETHandler);
export const POST = withApiErrorHandling(POSTHandler);
