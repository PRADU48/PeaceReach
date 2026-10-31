import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { clearAuthCookie } from "@/lib/auth";

// Forces the browser to clear cookies + storage for this origin.
// Useful when dev/prod changes cause stale cookies/localStorage to break UI.
const POSTHandler = async function POST() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const response = NextResponse.json({ ok: true });

  clearAuthCookie(response);

  // Note: Not all browsers clear everything, but this is the best supported
  // server-driven way to avoid "manually clear site data" during development.
  response.headers.set("Clear-Site-Data", '"cache","cookies","storage"');

  return response;
}

export const POST = withApiErrorHandling(POSTHandler);
