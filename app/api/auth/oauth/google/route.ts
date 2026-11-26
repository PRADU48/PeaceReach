import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import {
  getGoogleOAuthScopes,
  getSupabaseOAuthCallbackUrl,
  getSupabaseServerClient
} from "@/lib/supabase-oauth";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const requestedMode = requestUrl.searchParams.get("mode");

  // Third-party OAuth login/signup is disabled; OAuth is strictly for authenticated Gmail inbox connection.
  if (requestedMode && requestedMode !== "connect") {
    return NextResponse.json(
      { error: "Third-party OAuth login and signup are disabled. Use email and password." },
      { status: 403 }
    );
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }

  const callbackParams = new URLSearchParams({ mode: "connect" });

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: getSupabaseOAuthCallbackUrl(callbackParams),
      scopes: getGoogleOAuthScopes(),
      queryParams: {
        access_type: "offline",
        prompt: "consent"
      }
    }
  });

  if (error || !data?.url) {
    return NextResponse.redirect(
      new URL(`/inboxes?error=${encodeURIComponent(error?.message || "oauth_init_failed")}`, requestUrl.origin)
    );
  }

  return NextResponse.redirect(data.url);
}
