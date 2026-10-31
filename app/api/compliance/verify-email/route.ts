import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { consumeComplianceVerificationToken } from "@/lib/compliance-store";
import { markComplianceEmailVerified } from "@/lib/compliance";

const GETHandler = async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  if (!token) {
    return NextResponse.redirect(new URL("/login?verified=invalid", url));
  }

  const resolved = await consumeComplianceVerificationToken(token);
  if (!resolved) {
    return NextResponse.redirect(new URL("/login?verified=expired", url));
  }

  await markComplianceEmailVerified(resolved.userId);
  return NextResponse.redirect(new URL("/dashboard?verified=1", url));
}

export const GET = withApiErrorHandling(GETHandler);
