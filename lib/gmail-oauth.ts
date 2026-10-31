export const GMAIL_OAUTH_CALLBACK_PATH = "/api/auth/oauth/callback";
export const GMAIL_OAUTH_DEFAULT_APP_URL = "https://pacereach.com";

export const GMAIL_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid"
] as const;

const APP_URL_ENV_KEYS = [
  "APP_URL",
  "NEXT_PUBLIC_APP_URL",
  "BASE_URL",
  "NEXTAUTH_URL",
  "AUTH_URL"
] as const;

function normalizeAppUrl(raw: string | undefined) {
  if (!raw) {
    return null;
  }

  const value = raw.trim().replace(/\/+$/, "");
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }
    if (process.env.NODE_ENV === "production" && url.hostname === "localhost") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function getAppBaseUrl() {
  for (const key of APP_URL_ENV_KEYS) {
    const normalized = normalizeAppUrl(process.env[key]);
    if (normalized) {
      return normalized;
    }
  }

  return process.env.NODE_ENV === "production"
    ? GMAIL_OAUTH_DEFAULT_APP_URL
    : "http://localhost:3000";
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
