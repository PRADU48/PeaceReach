import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const targetUrl = new URL("/api/auth/oauth/callback", requestUrl.origin);
  targetUrl.search = requestUrl.search;
  targetUrl.searchParams.set("mode", "connect");

  return NextResponse.redirect(targetUrl);
}
