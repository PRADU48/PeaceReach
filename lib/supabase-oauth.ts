import { createClient, type Session } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getAppBaseUrl, GMAIL_OAUTH_SCOPES } from "@/lib/gmail-oauth";

export type OAuthMode = "login" | "signup" | "connect";

export type StoredGmailOAuthCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  status: "connected" | "reconnect_required";
  supabaseAccessToken?: string;
  supabaseRefreshToken?: string;
};

const SUPABASE_AUTH_CALLBACK_PATH = "/api/auth/oauth/callback";

function getSupabaseUrl() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
}

function getSupabasePublishableKey() {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
}

export function getSupabaseOAuthClient() {
  const supabaseUrl = getSupabaseUrl();
  const publishableKey = getSupabasePublishableKey();

  if (!supabaseUrl || !publishableKey) {
    throw new Error("Supabase OAuth is not configured.");
  }

  return createClient(supabaseUrl, publishableKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false
    }
  });
}

export async function getSupabaseServerClient() {
  const supabaseUrl = getSupabaseUrl();
  const publishableKey = getSupabasePublishableKey();

  if (!supabaseUrl || !publishableKey) {
    throw new Error("Supabase OAuth is not configured.");
  }

  const cookieStore = await cookies();

  return createServerClient(supabaseUrl, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Safe to ignore in middleware or static render
        }
      }
    }
  });
}

export function getSupabaseOAuthCallbackUrl(params?: URLSearchParams) {
  const callbackUrl = new URL(SUPABASE_AUTH_CALLBACK_PATH, getAppBaseUrl());
  if (params) {
    callbackUrl.search = params.toString();
  }
  return callbackUrl.toString();
}

export function getSessionEmail(session: Session) {
  const userEmail = session.user.email;
  if (typeof userEmail === "string" && userEmail.includes("@")) {
    return userEmail.trim().toLowerCase();
  }

  const identityEmail = session.user.identities
    ?.map((identity) => identity.identity_data?.email)
    .find((email): email is string => typeof email === "string" && email.includes("@"));

  return identityEmail?.trim().toLowerCase() ?? null;
}

export function buildStoredGmailCredentials(session: Session): StoredGmailOAuthCredentials | null {
  if (!session.provider_token) {
    return null;
  }

  const expiresAt = session.expires_at ? session.expires_at * 1000 : Date.now() + 60 * 60 * 1000;

  return {
    accessToken: session.provider_token,
    refreshToken: session.provider_refresh_token ?? "",
    expiresAt,
    status: "connected",
    supabaseAccessToken: session.access_token,
    supabaseRefreshToken: session.refresh_token
  };
}

export function getGoogleOAuthScopes() {
  return GMAIL_OAUTH_SCOPES.join(" ");
}

export async function refreshStoredGmailCredentials(
  credentials: StoredGmailOAuthCredentials
): Promise<StoredGmailOAuthCredentials> {
  if (!credentials.supabaseAccessToken || !credentials.supabaseRefreshToken) {
    return {
      ...credentials,
      status: "reconnect_required"
    };
  }

  const supabase = getSupabaseOAuthClient();
  const { data: setSessionData, error: setSessionError } = await supabase.auth.setSession({
    access_token: credentials.supabaseAccessToken,
    refresh_token: credentials.supabaseRefreshToken
  });
  if (setSessionError || !setSessionData.session) {
    return {
      ...credentials,
      status: "reconnect_required"
    };
  }

  const { data, error } = await supabase.auth.refreshSession();
  if (error || !data.session?.provider_token) {
    return {
      ...credentials,
      status: "reconnect_required"
    };
  }

  return {
    accessToken: data.session.provider_token,
    refreshToken: data.session.provider_refresh_token ?? credentials.refreshToken,
    expiresAt: data.session.expires_at ? data.session.expires_at * 1000 : Date.now() + 60 * 60 * 1000,
    status: "connected",
    supabaseAccessToken: data.session.access_token,
    supabaseRefreshToken: data.session.refresh_token
  };
}
