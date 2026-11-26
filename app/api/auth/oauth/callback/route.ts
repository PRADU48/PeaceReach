import { NextResponse } from "next/server";
import { encryptValue } from "@/lib/crypto";
import { checkRateLimits, getClientIp } from "@/lib/rate-limit";
import { requireApiAccess } from "@/lib/api-access";
import { listSmtpAccountsByUserId, saveSmtpAccount } from "@/lib/smtp-store";
import {
  buildStoredGmailCredentials,
  getSessionEmail,
  getSupabaseServerClient
} from "@/lib/supabase-oauth";

async function saveGmailAccountForUser(userId: string, email: string, encryptedPassword: string) {
  const existingAccounts = await listSmtpAccountsByUserId(userId);
  const duplicate = existingAccounts.find(
    (account) => account.fromEmail.trim().toLowerCase() === email
  );

  await saveSmtpAccount(userId, {
    ...(duplicate?.id ? { id: duplicate.id } : {}),
    host: "gmail",
    port: 443,
    username: email,
    encryptedPassword,
    fromEmail: email,
    secure: true
  });

  const { trackEvent } = await import("@/lib/event-tracker");
  await trackEvent("smtp_connected", userId, { host: "gmail", fromEmail: email, isNew: !duplicate });
}

function redirectWithError(requestUrl: URL, error: string) {
  return NextResponse.redirect(new URL(`/inboxes?error=${encodeURIComponent(error)}`, requestUrl.origin));
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const requestedMode = requestUrl.searchParams.get("mode");
  const code = requestUrl.searchParams.get("code");
  const error = requestUrl.searchParams.get("error");
  const ip = getClientIp(request);

  // Third-party OAuth login/signup is disabled; only authenticated Gmail inbox connection is supported.
  if (requestedMode && requestedMode !== "connect") {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent("Third-party login is disabled. Sign in with email and password.")}`, requestUrl.origin)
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

  if (error) {
    return redirectWithError(requestUrl, error === "access_denied" ? "google_testing_mode" : error);
  }

  if (!code) {
    return redirectWithError(requestUrl, "missing_code");
  }

  const rateLimit = await checkRateLimits([
    {
      key: `oauth-google:connect:ip:${ip}`,
      limit: 15,
      windowMs: 15 * 60 * 1000
    }
  ]);
  if (!rateLimit.allowed) {
    return redirectWithError(requestUrl, "too_many_oauth_attempts");
  }

  const supabase = await getSupabaseServerClient();
  const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  const session = data.session;

  if (exchangeError || !session) {
    return redirectWithError(requestUrl, exchangeError?.message || "supabase_oauth_exchange_failed");
  }

  const email = getSessionEmail(session);
  if (!email) {
    return redirectWithError(requestUrl, "missing_google_email");
  }

  const gmailCredentials = buildStoredGmailCredentials(session);
  if (!gmailCredentials) {
    return redirectWithError(requestUrl, "missing_gmail_token");
  }

  await saveGmailAccountForUser(access.user.id, email, encryptValue(JSON.stringify(gmailCredentials)));
  return NextResponse.redirect(new URL("/inboxes?success=gmail_connected", requestUrl.origin));
}
