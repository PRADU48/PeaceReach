export const DEFAULT_SITE_URL = "https://pacereach.com";

function normalizeSiteUrl(raw: string | undefined) {
  if (!raw) {
    return DEFAULT_SITE_URL;
  }

  const value = raw.trim();
  if (!value.startsWith("http://") && !value.startsWith("https://")) {
    return DEFAULT_SITE_URL;
  }

  return value.replace(/\/+$/, "");
}

export const siteUrl = normalizeSiteUrl(process.env.APP_URL);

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
