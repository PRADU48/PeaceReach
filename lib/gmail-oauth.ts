import { requireSiteUrl } from "@/lib/site";

export const GMAIL_OAUTH_CALLBACK_PATH = "/api/auth/oauth/callback";

export const GMAIL_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid"
] as const;

export function getAppBaseUrl() {
  return requireSiteUrl();
}

export function getGmailOAuthRedirectUri() {
  return `${getAppBaseUrl()}${GMAIL_OAUTH_CALLBACK_PATH}`;
}

export function getGmailOAuthErrorMessage(error: string) {
  if (error === "access_denied" || error === "google_testing_mode") {
    return "Google connection failed because the app is still in Google testing mode. Please contact support or ask the admin to add your email as a test user.";
  }

  return error;
}
