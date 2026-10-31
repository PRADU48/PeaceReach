import { NextResponse } from "next/server";
import { requireAdminApiUser } from "@/lib/admin-access";
import { getPerfReport } from "@/lib/perf-observability";
import { withApiErrorHandling } from "@/lib/error-core";

const GETHandler = async function GET(_request: Request) {
  const access = await requireAdminApiUser();
  if (!access.ok) {
    return access.response;
  }

  const report = getPerfReport();
  const response = NextResponse.json({ ok: true, data: report }, { status: 200 });
  response.headers.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
  return response;
};

export const GET = withApiErrorHandling(GETHandler);
