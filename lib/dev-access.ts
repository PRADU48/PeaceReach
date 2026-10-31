const BUILTIN_DEV_EMAILS = [
  "dev@example.com",
  "demo@example.com",
  "admin@example.com"
];

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function getPrivilegedDevEmails() {
  if (process.env.NODE_ENV === "production") {
    return new Set<string>();
  }

  const emails = new Set(BUILTIN_DEV_EMAILS.map(normalizeEmail));

  const envEmails = [process.env.DEV_ACCESS_EMAIL, process.env.GUIDE_PREVIEW_EMAILS]
    .filter(Boolean)
    .flatMap((value) => (value as string).split(","))
    .map(normalizeEmail)
    .filter(Boolean);

  envEmails.forEach((email) => emails.add(email));

  return emails;
}

export function isPrivilegedDevEmail(email?: string | null) {
  if (!email) return false;
  return getPrivilegedDevEmails().has(normalizeEmail(email));
}
