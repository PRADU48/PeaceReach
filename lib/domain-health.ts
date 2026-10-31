import { promises as dns } from "dns";

export type DomainHealthStatus = "healthy" | "warning" | "critical";

export type DomainHealthReport = {
  domain: string;
  fromEmail: string | null;
  status: DomainHealthStatus;
  score: number;
  spf: boolean;
  dkim: boolean;
  dmarc: boolean;
  smtpDomainMatch: boolean;
  missingRecords: string[];
  recommendations: string[];
  disclaimer: string;
  checkedAt: string;
};

const FREE_MAILBOX_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com"
]);

const DKIM_SELECTORS = ["default", "google", "selector1", "selector2", "k1", "s1", "mail", "dkim"];

function extractDomain(emailOrDomain: string) {
  const value = emailOrDomain.trim().toLowerCase();
  if (value.includes("@")) {
    return value.split("@")[1] || "";
  }
  return value.replace(/^\.+/, "");
}

async function resolveTxtSafe(name: string): Promise<string[]> {
  try {
    const records = await dns.resolveTxt(name);
    return records.map((chunks) => chunks.join("")).map((record) => record.trim());
  } catch {
    return [];
  }
}

async function hasSpfRecord(domain: string) {
  const records = await resolveTxtSafe(domain);
  return records.some((record) => /^v=spf1/i.test(record));
}

async function hasDmarcRecord(domain: string) {
  const records = await resolveTxtSafe(`_dmarc.${domain}`);
  return records.some((record) => /^v=DMARC1/i.test(record));
}

async function hasDkimRecord(domain: string) {
  for (const selector of DKIM_SELECTORS) {
    const records = await resolveTxtSafe(`${selector}._domainkey.${domain}`);
    if (records.some((record) => /v=DKIM1|k=rsa|p=/i.test(record))) {
      return true;
    }
  }

  const rootRecords = await resolveTxtSafe(domain);
  return rootRecords.some((record) => /v=DKIM1/i.test(record));
}

export async function checkDomainHealth(input: {
  domain?: string;
  fromEmail?: string | null;
}): Promise<DomainHealthReport> {
  const fromEmail = input.fromEmail?.trim().toLowerCase() || null;
  const domain = extractDomain(input.domain || fromEmail || "");

  const missingRecords: string[] = [];
  const recommendations: string[] = [];

  if (!domain) {
    return {
      domain: "",
      fromEmail,
      status: "critical",
      score: 0,
      spf: false,
      dkim: false,
      dmarc: false,
      smtpDomainMatch: false,
      missingRecords: ["sending_domain"],
      recommendations: ["Connect Gmail with a valid from address to run domain checks."],
      disclaimer: "DNS checks are indicative only and do not guarantee inbox placement.",
      checkedAt: new Date().toISOString()
    };
  }

  const smtpDomainMatch = fromEmail ? extractDomain(fromEmail) === domain : true;
  if (fromEmail && !smtpDomainMatch) {
    recommendations.push("Gmail from-address domain should match the domain you authenticate for outreach.");
  }

  if (FREE_MAILBOX_DOMAINS.has(domain)) {
    return {
      domain,
      fromEmail,
      status: "warning",
      score: 35,
      spf: false,
      dkim: false,
      dmarc: false,
      smtpDomainMatch,
      missingRecords: ["business_domain"],
      recommendations: [
        "Use a business domain you control instead of a free mailbox for cold outreach.",
        "Configure SPF, DKIM, and DMARC on your sending domain via your DNS provider."
      ],
      disclaimer: "DNS checks are indicative only and do not guarantee inbox placement.",
      checkedAt: new Date().toISOString()
    };
  }

  const [spf, dkim, dmarc] = await Promise.all([
    hasSpfRecord(domain),
    hasDkimRecord(domain),
    hasDmarcRecord(domain)
  ]);

  if (!spf) missingRecords.push("spf");
  if (!dkim) missingRecords.push("dkim");
  if (!dmarc) missingRecords.push("dmarc");
  if (!smtpDomainMatch) missingRecords.push("smtp_domain_match");

  if (!spf) recommendations.push("Add an SPF TXT record authorizing your sending provider.");
  if (!dkim) recommendations.push("Enable DKIM signing in your email provider and publish the public key in DNS.");
  if (!dmarc) recommendations.push("Publish a DMARC policy at _dmarc." + domain + " (start with p=none for monitoring).");
  if (recommendations.length === 0) {
    recommendations.push("DNS basics look configured. Keep volume gradual and monitor bounce trends.");
  }

  const configuredCount = [spf, dkim, dmarc].filter(Boolean).length;
  let score = configuredCount * 28 + (smtpDomainMatch ? 16 : 0);
  let status: DomainHealthStatus = "healthy";

  if (configuredCount === 0 || !smtpDomainMatch) {
    status = "critical";
    score = Math.min(score, 25);
  } else if (configuredCount < 3) {
    status = "warning";
    score = Math.min(score, 72);
  }

  if (status !== "healthy") {
    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("domain_health_warning", null, { domain, status, score, missing: missingRecords });
  }

  return {
    domain,
    fromEmail,
    status,
    score: Math.min(100, score),
    spf,
    dkim,
    dmarc,
    smtpDomainMatch,
    missingRecords,
    recommendations,
    disclaimer: "DNS checks are indicative only and do not guarantee inbox placement.",
    checkedAt: new Date().toISOString()
  };
}
