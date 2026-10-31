import { LEGAL_SUPPORT_EMAIL } from "@/lib/legal";
import { countSentEmailLogsForUser } from "@/lib/local-store";
import { startOfUtcDay } from "@/lib/date";
import {
  ComplianceProfile,
  ComplianceRiskLevel,
  countComplianceEvents,
  createComplianceVerificationToken,
  getComplianceProfile,
  hashComplianceValue,
  recordComplianceEvent,
  upsertComplianceProfile
} from "@/lib/compliance-store";
import { sendTransactionalEmail, isTransactionalEmailConfigured } from "@/lib/transactional-mail";
import { pool } from "@/lib/db";
import { hasSupabaseRestAccess, isDatabaseUnavailable, supabaseRestRequest } from "@/lib/shared-persistence";
import {
  buildDeliverabilityRiskTriggers,
  getDeliverabilityMetricsForCompliance
} from "@/lib/deliverability";

type RiskTrigger = {
  code: string;
  message: string;
  points: number;
};

type SignupRiskInput = {
  email: string;
  ip: string;
  fingerprint: string | null;
  malformed?: boolean | undefined;
};

type SendRiskInput = {
  userId: string;
  email: string;
  ip: string;
  fingerprint: string | null;
  recipientCount: number;
  dailyLimit: number;
};

export type ComplianceAssessment = {
  score: number;
  riskLevel: ComplianceRiskLevel;
  enforcementLevel: ComplianceRiskLevel;
  triggers: RiskTrigger[];
  reasonSummary: string;
  sendLimitOverride: number | null;
  requiresEmailVerification: boolean;
  sendingRestricted: boolean;
  accountLocked: boolean;
  manualReviewRequired: boolean;
};

export type ComplianceOverview = ComplianceProfile & {
  headline: string;
  detail: string;
  supportEmail: string;
  canSendCampaigns: boolean;
};

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "tempmail.com",
  "10minutemail.com",
  "yopmail.com",
  "sharklasers.com",
  "trashmail.com",
  "emailondeck.com",
  "dispostable.com",
  "temp-mail.org",
  "maildrop.cc"
]);

const TEMP_INBOX_DOMAINS = new Set([
  "getnada.com",
  "inboxbear.com",
  "moakt.com",
  "dropmail.me",
  "mailnesia.com",
  "mail7.io",
  "tempail.com"
]);

const RISKY_ROLE_PREFIXES = new Set([
  "admin",
  "billing",
  "compliance",
  "contact",
  "hello",
  "info",
  "legal",
  "noreply",
  "office",
  "ops",
  "sales",
  "security",
  "support",
  "team"
]);

const BOUNCE_RISK_PATTERNS = [/^test/i, /^fake/i, /^demo/i, /\+test/i, /\d{5,}/, /example/i];
const COMPLAINT_TERMS = /complaint|blacklist|abuse|spam|unsolicited|blocked by recipient/i;
const BAD_DELIVERY_TERMS = /mailbox unavailable|user unknown|invalid recipient|domain not found|relay denied/i;

function getEnvNumber(name: string, fallback: number) {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getQaComplianceAllowlist() {
  const raw = process.env.PACEREACH_QA_COMPLIANCE_ALLOWLIST || "";
  return new Set(
    raw
      .split(",")
      .map((value) => normalizeEmail(value))
      .filter(Boolean)
  );
}

function shouldDowngradeQaCompliance(email: string) {
  const normalized = normalizeEmail(email);
  const devEmail = (process.env.DEV_ACCESS_EMAIL || "").trim().toLowerCase();
  if (devEmail && normalized === devEmail) {
    return true;
  }
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return getQaComplianceAllowlist().has(normalized);
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function getRiskLevel(score: number): ComplianceRiskLevel {
  if (score >= 85) return "critical";
  if (score >= 65) return "high";
  if (score >= 35) return "medium";
  return "low";
}

function deriveEnforcement(score: number): ComplianceAssessment["enforcementLevel"] {
  return getRiskLevel(score);
}

function summarizeTriggers(triggers: RiskTrigger[]) {
  if (triggers.length === 0) {
    return "No meaningful compliance risk detected.";
  }

  return triggers
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((trigger) => trigger.message)
    .join(" ");
}

function getEmailParts(email: string) {
  const normalized = normalizeEmail(email);
  const [local = "", domain = ""] = normalized.split("@");
  return { normalized, local, domain };
}

function buildAssessment(scoreBase: number, triggers: RiskTrigger[]): ComplianceAssessment {
  const triggerScore = triggers.reduce((sum, trigger) => sum + trigger.points, 0);
  const score = Math.max(0, Math.min(100, scoreBase + triggerScore));
  const enforcementLevel = deriveEnforcement(score);
  const riskLevel = getRiskLevel(score);
  const requiresEmailVerification = enforcementLevel === "medium";
  const sendingRestricted = enforcementLevel === "medium" || enforcementLevel === "high" || enforcementLevel === "critical";
  const accountLocked = enforcementLevel === "critical";
  const manualReviewRequired = enforcementLevel === "high" || enforcementLevel === "critical";
  const sendLimitOverride =
    enforcementLevel === "medium" ? getEnvNumber("PACEREACH_MEDIUM_RISK_SEND_CAP", 30) : null;

  return {
    score,
    riskLevel,
    enforcementLevel,
    triggers,
    reasonSummary: summarizeTriggers(triggers),
    sendLimitOverride,
    requiresEmailVerification,
    sendingRestricted,
    accountLocked,
    manualReviewRequired
  };
}

export function getComplianceFingerprint(request: Request) {
  const raw = request.headers.get("x-pacereach-fingerprint")?.trim();
  return raw || null;
}

export async function assessSignupRisk(input: SignupRiskInput): Promise<ComplianceAssessment> {
  const triggers: RiskTrigger[] = [];
  const { normalized, local, domain } = getEmailParts(input.email);
  const emailHash = hashComplianceValue(normalized);
  const ipHash = hashComplianceValue(input.ip);
  const fingerprintHash = hashComplianceValue(input.fingerprint);

  if (input.malformed) {
    triggers.push({
      code: "malformed_email",
      message: "The email address format is malformed.",
      points: 90
    });
  }

  if (DISPOSABLE_DOMAINS.has(domain)) {
    triggers.push({
      code: "disposable_domain",
      message: "Disposable inbox domains are not allowed for outreach accounts.",
      points: 50
    });
  }

  if (TEMP_INBOX_DOMAINS.has(domain)) {
    triggers.push({
      code: "temporary_inbox",
      message: "Temporary inbox providers create a high verification and abuse risk.",
      points: 40
    });
  }

  if (/^(test|fake|demo|sample|asdf|qwerty|mail)$/i.test(local) || local.includes("noreply")) {
    triggers.push({
      code: "fake_address_pattern",
      message: "The mailbox name looks like a test or fake address.",
      points: 24
    });
  }

  if (RISKY_ROLE_PREFIXES.has(local)) {
    triggers.push({
      code: "role_based_mailbox",
      message: "Role-based inboxes receive extra review because they are commonly used in low-intent signups.",
      points: 8
    });
  }

  if (BOUNCE_RISK_PATTERNS.some((pattern) => pattern.test(local))) {
    triggers.push({
      code: "bounce_risk_pattern",
      message: "The address pattern has elevated bounce risk.",
      points: 18
    });
  }

  const [recentIpSignups, recentFingerprintSignups, recentEmailAttempts, historicalDomainAbuse] = await Promise.all([
    ipHash
      ? countComplianceEvents({
          eventType: "signup_attempt",
          ipHash,
          since: new Date(Date.now() - 1000 * 60 * 60 * 24)
        })
      : 0,
    fingerprintHash
      ? countComplianceEvents({
          eventType: "signup_attempt",
          fingerprintHash,
          since: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7)
        })
      : 0,
    emailHash
      ? countComplianceEvents({
          eventType: "signup_attempt",
          emailHash,
          since: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7)
        })
      : 0,
    countComplianceEvents({
      eventType: "compliance_enforced",
      domain,
      since: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30)
    })
  ]);

  if (recentIpSignups >= 3) {
    triggers.push({
      code: "repeated_signup_ip",
      message: "Several recent signup attempts came from the same network.",
      points: recentIpSignups >= 6 ? 35 : 20
    });
  }

  if (recentFingerprintSignups >= 2) {
    triggers.push({
      code: "repeated_signup_fingerprint",
      message: "This device fingerprint has already been used for multiple accounts.",
      points: recentFingerprintSignups >= 4 ? 28 : 16
    });
  }

  if (recentEmailAttempts >= 2) {
    triggers.push({
      code: "repeated_email_attempt",
      message: "This inbox has been used in repeated signup attempts recently.",
      points: 12
    });
  }

  if (historicalDomainAbuse >= 4) {
    triggers.push({
      code: "domain_reputation_pattern",
      message: "Recent abuse activity from the same email domain raised its risk profile.",
      points: historicalDomainAbuse >= 10 ? 26 : 14
    });
  }

  return buildAssessment(0, triggers);
}

async function countEmailLogsByStatus(userId: string, status: "SENT" | "FAILED", since: Date) {
  try {
    const result = await pool.query(
      'SELECT COUNT(*)::int AS count FROM "EmailLog" WHERE "userId" = $1 AND status = $2 AND "createdAt" >= $3',
      [userId, status, since.toISOString()]
    );
    return Number(result.rows[0]?.count || 0);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const rows = await supabaseRestRequest<Array<{ id: string }>>("EmailLog", {
      query: new URLSearchParams({
        select: "id",
        userId: `eq.${userId}`,
        status: `eq.${status}`,
        createdAt: `gte.${since.toISOString()}`
      }).toString()
    });
    return rows.length;
  }

  return 0;
}

async function countRecentComplaintSignals(userId: string, since: Date) {
  try {
    const result = await pool.query(
      'SELECT error FROM "EmailLog" WHERE "userId" = $1 AND "createdAt" >= $2 AND error IS NOT NULL',
      [userId, since.toISOString()]
    );
    return result.rows.filter((row) => COMPLAINT_TERMS.test(String(row.error || ""))).length;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const rows = await supabaseRestRequest<Array<{ error: string | null }>>("EmailLog", {
      query: new URLSearchParams({
        select: "error",
        userId: `eq.${userId}`,
        createdAt: `gte.${since.toISOString()}`,
        error: "not.is.null"
      }).toString()
    });
    return rows.filter((row) => COMPLAINT_TERMS.test(String(row.error || ""))).length;
  }

  return 0;
}

async function countRecentFailureSignals(userId: string, since: Date) {
  try {
    const result = await pool.query(
      'SELECT error FROM "EmailLog" WHERE "userId" = $1 AND status = $2 AND "createdAt" >= $3 AND error IS NOT NULL',
      [userId, "FAILED", since.toISOString()]
    );
    return result.rows.filter((row) => BAD_DELIVERY_TERMS.test(String(row.error || ""))).length;
  } catch (error) {
    if (!isDatabaseUnavailable(error)) {
      throw error;
    }
  }

  if (hasSupabaseRestAccess()) {
    const rows = await supabaseRestRequest<Array<{ error: string | null }>>("EmailLog", {
      query: new URLSearchParams({
        select: "error",
        userId: `eq.${userId}`,
        status: "eq.FAILED",
        createdAt: `gte.${since.toISOString()}`,
        error: "not.is.null"
      }).toString()
    });
    return rows.filter((row) => BAD_DELIVERY_TERMS.test(String(row.error || ""))).length;
  }

  return 0;
}

async function countRecentSends(userId: string, since: Date) {
  return countSentEmailLogsForUser(userId, since);
}

export async function assessSendRisk(input: SendRiskInput): Promise<ComplianceAssessment> {
  const triggers: RiskTrigger[] = [];
  const existingProfile = await getComplianceProfile(input.userId);
  const sentToday = await countSentEmailLogsForUser(input.userId, startOfUtcDay());
  const projectedToday = sentToday + input.recipientCount;
  const recent15Minutes = await countRecentSends(input.userId, new Date(Date.now() - 1000 * 60 * 15));
  const [failed7d, complaints30d, deliveryFailureSignals] = await Promise.all([
    countEmailLogsByStatus(input.userId, "FAILED", new Date(Date.now() - 1000 * 60 * 60 * 24 * 7)),
    countRecentComplaintSignals(input.userId, new Date(Date.now() - 1000 * 60 * 60 * 24 * 30)),
    countRecentFailureSignals(input.userId, new Date(Date.now() - 1000 * 60 * 60 * 24 * 30))
  ]);

  if (projectedToday > input.dailyLimit) {
    triggers.push({
      code: "excessive_outreach_volume",
      message: "Projected sending volume is above the current daily allowance.",
      points: projectedToday > input.dailyLimit * 1.4 ? 34 : 18
    });
  } else if (projectedToday > input.dailyLimit * 0.8) {
    triggers.push({
      code: "near_daily_limit",
      message: "Sending volume is approaching the current daily threshold.",
      points: 10
    });
  }

  const rapidSendThreshold = Math.max(20, Math.round(input.dailyLimit * 0.2));
  if (recent15Minutes + input.recipientCount > rapidSendThreshold) {
    triggers.push({
      code: "rapid_sending_spike",
      message: "A rapid sending spike was detected over the last 15 minutes.",
      points: recent15Minutes > rapidSendThreshold ? 26 : 18
    });
  }

  const delivered7d = await countRecentSends(input.userId, new Date(Date.now() - 1000 * 60 * 60 * 24 * 7));
  const completionBase = Math.max(1, delivered7d + failed7d);
  const failureRatio = failed7d / completionBase;
  if (failureRatio >= 0.15) {
    triggers.push({
      code: "repeated_failed_deliveries",
      message: "Recent delivery failure rates are too high for safe campaign sending.",
      points: 38
    });
  } else if (failureRatio >= 0.08) {
    triggers.push({
      code: "delivery_failure_trend",
      message: "Recent delivery failures suggest list quality or inbox issues.",
      points: 20
    });
  }

  if (complaints30d > 0) {
    triggers.push({
      code: "spam_complaint_indicator",
      message: "Complaint or abuse-related delivery feedback was detected.",
      points: complaints30d >= 2 ? 45 : 32
    });
  }

  if (deliveryFailureSignals >= 3) {
    triggers.push({
      code: "suspicious_domain_reputation",
      message: "Recent failures indicate domain reputation or recipient validity issues.",
      points: 16
    });
  }

  const recentLaunches = await countComplianceEvents({
    eventType: "campaign_launch_attempt",
    userId: input.userId,
    since: new Date(Date.now() - 1000 * 60 * 30)
  });
  if (recentLaunches >= 4) {
    triggers.push({
      code: "repeated_launch_attempts",
      message: "Repeated campaign launch attempts were detected in a short period.",
      points: 14
    });
  }

  const siblingAccounts = await countComplianceEvents({
    eventType: "signup_attempt",
    ipHash: hashComplianceValue(input.ip),
    since: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7)
  });
  if (siblingAccounts >= 5) {
    triggers.push({
      code: "shared_ip_abuse_pattern",
      message: "The network behind this account is associated with repeated signups.",
      points: 14
    });
  }

  if (input.fingerprint) {
    const fingerprintAccounts = await countComplianceEvents({
      eventType: "signup_attempt",
      fingerprintHash: hashComplianceValue(input.fingerprint),
      since: new Date(Date.now() - 1000 * 60 * 60 * 24 * 14)
    });
    if (fingerprintAccounts >= 3) {
      triggers.push({
        code: "shared_fingerprint_abuse_pattern",
        message: "The same browser fingerprint has been used across multiple accounts.",
        points: 16
      });
    }
  }

  const historyBase = existingProfile ? Math.min(24, Math.round(existingProfile.riskScore * 0.3)) : 0;
  if (existingProfile && existingProfile.riskLevel !== "low") {
    triggers.push({
      code: "prior_risk_history",
      message: "Prior compliance risk remains on the account and increases review sensitivity.",
      points: historyBase
    });
  }

  const deliverabilityMetrics = await getDeliverabilityMetricsForCompliance(input.userId);
  triggers.push(
    ...buildDeliverabilityRiskTriggers({
      bounceRate: deliverabilityMetrics.bounceRate,
      complaintRate: deliverabilityMetrics.complaintRate,
      campaignsPaused: deliverabilityMetrics.campaignsPaused
    })
  );

  const assessment = buildAssessment(0, triggers);
  if (!shouldDowngradeQaCompliance(input.email)) {
    return assessment;
  }

  return {
    ...assessment,
    score: Math.min(assessment.score, 20),
    riskLevel: "low",
    enforcementLevel: "low",
    requiresEmailVerification: false,
    sendingRestricted: false,
    accountLocked: false,
    manualReviewRequired: false,
    sendLimitOverride: null,
    reasonSummary: `QA allowlisted account in non-production. Raw assessment: ${assessment.reasonSummary}`
  };
}

export async function applyAssessment(input: {
  userId: string;
  email: string;
  assessment: ComplianceAssessment;
  eventType: string;
  ip: string;
  fingerprint: string | null;
  metadata?: Record<string, unknown>;
}) {
  const existing = await getComplianceProfile(input.userId);
  const now = new Date().toISOString();
  const profile = await upsertComplianceProfile({
    userId: input.userId,
    email: input.email,
    riskScore: input.assessment.score,
    riskLevel: input.assessment.riskLevel,
    enforcementLevel: input.assessment.enforcementLevel,
    requiresEmailVerification: input.assessment.requiresEmailVerification,
    emailVerifiedAt:
      input.assessment.requiresEmailVerification === false
        ? existing?.emailVerifiedAt || now
        : existing?.emailVerifiedAt || null,
    sendingRestricted: input.assessment.sendingRestricted,
    accountLocked: input.assessment.accountLocked,
    manualReviewRequired: input.assessment.manualReviewRequired,
    sendLimitOverride: input.assessment.sendLimitOverride,
    reasonSummary: input.assessment.reasonSummary,
    triggerCodes: input.assessment.triggers.map((trigger) => trigger.code),
    lastEvaluatedAt: now,
    ...(existing?.createdAt ? {createdAt: existing.createdAt} : {}),
    updatedAt: now
  });

  await recordComplianceEvent({
    userId: input.userId,
    email: input.email,
    emailHash: hashComplianceValue(input.email),
    domain: getEmailParts(input.email).domain,
    ipHash: hashComplianceValue(input.ip),
    fingerprintHash: hashComplianceValue(input.fingerprint),
    eventType: input.eventType,
    riskDelta: input.assessment.score,
    reason: input.assessment.reasonSummary,
    triggerCode: input.assessment.triggers[0]?.code || null,
    metadata: input.metadata ? JSON.stringify(input.metadata) : null
  });

  if (input.assessment.enforcementLevel === "high" || input.assessment.enforcementLevel === "critical") {
    await recordComplianceEvent({
      userId: input.userId,
      email: input.email,
      emailHash: hashComplianceValue(input.email),
      domain: getEmailParts(input.email).domain,
      ipHash: hashComplianceValue(input.ip),
      fingerprintHash: hashComplianceValue(input.fingerprint),
      eventType: "compliance_enforced",
      riskDelta: input.assessment.score,
      reason: input.assessment.reasonSummary,
      triggerCode: input.assessment.triggers[0]?.code || null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null
    });
  }

  return profile;
}

export async function markComplianceEmailVerified(userId: string) {
  const existing = await getComplianceProfile(userId);
  if (!existing) {
    return null;
  }

  return upsertComplianceProfile({
    ...existing,
    requiresEmailVerification: false,
    emailVerifiedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
}

function getSupportUrl(reason: string) {
  const subject = encodeURIComponent("PaceReach compliance review");
  const body = encodeURIComponent(`Please review this compliance restriction:\n\n${reason}`);
  return `mailto:${LEGAL_SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}

export function getCompliancePresentation(profile: ComplianceProfile | null): ComplianceOverview | null {
  if (!profile) {
    return null;
  }

  let headline = "Sending available";
  let detail = "No current compliance restrictions are blocking outreach.";

  if (profile.enforcementLevel === "medium") {
    headline = "Verification required";
    detail =
      "We noticed unusual account or sending patterns. Verify your email and keep volume lower until the account settles.";
  } else if (profile.enforcementLevel === "high") {
    headline = "Manual review required";
    detail =
      "Outreach is paused while we review recent signals that could hurt deliverability or violate acceptable use.";
  } else if (profile.enforcementLevel === "critical") {
    headline = "Account locked for review";
    detail =
      "Sending access has been revoked because recent activity looks abusive or fraudulent. Support can review and reopen legitimate accounts.";
  }

  return {
    ...profile,
    headline,
    detail,
    supportEmail: LEGAL_SUPPORT_EMAIL,
    canSendCampaigns:
      !profile.accountLocked &&
      !profile.manualReviewRequired &&
      !profile.requiresEmailVerification &&
      !profile.sendingRestricted
  };
}

export async function getComplianceOverview(userId: string) {
  const profile = await getComplianceProfile(userId);
  return getCompliancePresentation(profile);
}

export async function maybeSendVerificationEmail(userId: string, email: string) {
  const profile = await getComplianceProfile(userId);
  if (!profile?.requiresEmailVerification) {
    return { sent: false };
  }

  if (!isTransactionalEmailConfigured()) {
    return { sent: false };
  }

  const rawToken = await createComplianceVerificationToken(userId);
  const appUrl = process.env.APP_URL?.replace(/\/$/, "") || "http://localhost:3000";
  const verificationUrl = `${appUrl}/api/compliance/verify-email?token=${encodeURIComponent(rawToken)}`;
  const reason = profile.reasonSummary || "unusual signup activity";

  await sendTransactionalEmail({
    to: email,
    subject: "Verify your PaceReach email before sending",
    text: `We noticed ${reason}. Please verify your email before launching campaigns: ${verificationUrl}`,
    html: `<p>We noticed ${reason}.</p><p>Please verify your email before launching campaigns.</p><p><a href="${verificationUrl}">Verify email</a></p><p>If you need help, contact <a href="mailto:${LEGAL_SUPPORT_EMAIL}">${LEGAL_SUPPORT_EMAIL}</a>.</p>`
  });

  return { sent: true, verificationUrl };
}

export function getComplianceSupportUrl(reason: string) {
  return getSupportUrl(reason);
}

export function buildComplianceApiError(profile: ComplianceOverview | null) {
  if (!profile) {
    return null;
  }

  if (profile.enforcementLevel === "critical") {
    return {
      error: "Account access is locked pending a compliance review.",
      code: "ACCOUNT_LOCKED",
      compliance: profile
    };
  }

  if (profile.enforcementLevel === "high") {
    return {
      error: "Outreach is temporarily suspended pending manual review.",
      code: "COMPLIANCE_REVIEW_REQUIRED",
      compliance: profile
    };
  }

  if (profile.enforcementLevel === "medium") {
    return {
      error: "Email verification is required before sending more campaigns.",
      code: "EMAIL_VERIFICATION_REQUIRED",
      compliance: profile
    };
  }

  return null;
}
