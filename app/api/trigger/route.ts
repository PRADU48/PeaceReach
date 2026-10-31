import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Trigger.dev integration is disabled in this build. Use the internal cron endpoints for queue, renewal, and reconciliation jobs."
    },
    { status: 410 }
  );
}
