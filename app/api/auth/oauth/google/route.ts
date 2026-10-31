import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import {
  getGoogleOAuthScopes,
  getSupabaseOAuthCallbackUrl,
  getSupabaseServerClient,
  type OAuthMode
} from "@/lib/supabase-oauth";
import {
  LEGAL_ACCEPTANCE_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_OF_SERVICE_VERSION
} from "@/lib/legal";

function sanitizeMode(value: string | null): OAuthMode {
  if (value === "signup" || value === "connect") {
    return value;
  }
  return "login";
}

function sanitizeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "";
  }
  return value;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const mode = sanitizeMode(requestUrl.searchParams.get("mode"));
  const next = sanitizeNext(requestUrl.searchParams.get("next"));

  if (mode === "connect") {
    const access = await requireApiAccess({
      request,
      requireLegal: true,
      requirePlan: true
    });
    if (!access.ok) {
      return access.response;
    }
  }

  if (mode === "signup") {
    const acceptedTerms = requestUrl.searchParams.get("acceptedTerms") === "true";
    const acceptedPrivacy = requestUrl.searchParams.get("acceptedPrivacy") === "true";
    const termsVersion = requestUrl.searchParams.get("termsVersion");
    const privacyVersion = requestUrl.searchParams.get("privacyVersion");
    const legalVersion = requestUrl.searchParams.get("legalVersion");

    if (
      !acceptedTerms ||
      !acceptedPrivacy ||
      termsVersion !== TERMS_OF_SERVICE_VERSION ||
      privacyVersion !== PRIVACY_POLICY_VERSION ||
      legalVersion !== LEGAL_ACCEPTANCE_VERSION
    ) {
      return NextResponse.redirect(
        new URL(`/signup?error=${encodeURIComponent("legal_acceptance_required")}`, requestUrl.origin)
      );
    }
  }

  const callbackParams = new URLSearchParams({ mode });
  if (next) {
    callbackParams.set("next", next);
  }
  if (mode === "signup") {
    callbackParams.set("legalVersion", LEGAL_ACCEPTANCE_VERSION);
    callbackParams.set("termsVersion", TERMS_OF_SERVICE_VERSION);
    callbackParams.set("privacyVersion", PRIVACY_POLICY_VERSION);
  }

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

  if (error || !data.url) {
    const fallbackPath = mode === "connect" ? "/inboxes" : mode === "signup" ? "/signup" : "/login";
    return NextResponse.redirect(
      new URL(`${fallbackPath}?error=${encodeURIComponent(error?.message || "supabase_oauth_failed")}`, requestUrl.origin)
    );
  }

  return NextResponse.redirect(data.url);
}
