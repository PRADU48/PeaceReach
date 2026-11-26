const DEV_DEFAULT_SITE_URL = "http://localhost:3000";
const BUILD_FALLBACK_SITE_URL = "https://app.example.com";

const SITE_URL_ENV_KEYS = [
  "APP_URL",
  "NEXT_PUBLIC_APP_URL",
  "BASE_URL",
  "NEXTAUTH_URL",
  "AUTH_URL"
] as const;

export function normalizeSiteUrl(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }

  const value = raw.trim().replace(/\/+$/, "");
  if (!value.startsWith("http://") && !value.startsWith("https://")) {
    return null;
  }

  try {
    const parsed = new URL(value);
    if (process.env.NODE_ENV === "production" && parsed.hostname === "localhost") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getSiteUrl(): string {
  for (const key of SITE_URL_ENV_KEYS) {
    const normalized = normalizeSiteUrl(process.env[key]);
    if (normalized) {
      return normalized;
    }
  }

  return process.env.NODE_ENV === "production"
    ? BUILD_FALLBACK_SITE_URL
    : DEV_DEFAULT_SITE_URL;
}

export function requireSiteUrl(): string {
  for (const key of SITE_URL_ENV_KEYS) {
    const normalized = normalizeSiteUrl(process.env[key]);
    if (normalized) {
      return normalized;
    }
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_URL must be configured in production");
  }

  return DEV_DEFAULT_SITE_URL;
}

export function getSiteDomain(): string {
  try {
    return new URL(getSiteUrl()).hostname;
  } catch {
    return "localhost";
  }
}

export const siteUrl = getSiteUrl();

export const PUBLIC_INDEXABLE_PATHS = [
  "/",
  "/pricing",
  "/privacy",
  "/terms",
  "/cookie-policy",
  "/acceptable-use",
  "/refund-policy",
  "/billing-policy",
  "/subprocessors",
  "/contact",
  "/faq",
  "/dpa",
  "/gmail-limited-use",
  "/anti-spam"
] as const;

export const PRIVATE_PATH_PREFIXES = [
  "/dashboard",
  "/campaigns",
  "/templates",
  "/inboxes",
  "/history",
  "/feature-center",
  "/payments",
  "/onboarding",
  "/guide",
  "/quick-start",
  "/legal",
  "/account-suspended",
  "/deliverability"
] as const;

export function toAbsoluteUrl(path: string) {
  const normalizedPath = path === "/" ? "/" : `/${path.replace(/^\/+/, "")}`;
  return `${siteUrl}${normalizedPath}`;
}
