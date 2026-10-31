import { requireApiAccess } from "@/lib/api-access";
import { getPlanById } from "@/lib/plan-limits";
import { NextResponse } from "next/server";
import { withApiErrorHandling } from "@/lib/error-core";

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({ request, requirePlan: true });
  if (!access.ok) {
    return access.response;
  }

  const plan = getPlanById(access.user.currentPlanId);
  if (!plan || plan.id === "lite") {
    return NextResponse.json(
      { error: "Warmup is not included in the Lite plan. Upgrade to Starter." },
      { status: 403 }
    );
  }

  return NextResponse.json({ success: true, enabled: true });
};

export const GET = withApiErrorHandling(GETHandler);
