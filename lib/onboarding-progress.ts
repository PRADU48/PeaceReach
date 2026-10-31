import { getComplianceProfile } from "@/lib/compliance-store";
import { countSuppressionsForUser } from "@/lib/deliverability-store";
import { checkDomainHealth } from "@/lib/domain-health";
import { pool } from "@/lib/db";
import { isDatabaseConfigured, isDatabaseUnavailable } from "@/lib/shared-persistence";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import type { CurrentUser } from "@/lib/auth";

export type OnboardingStepId =
  | "verify_email"
  | "connect_smtp"
  | "domain_health"
  | "suppression_list"
  | "test_campaign";

export type OnboardingStep = {
  id: OnboardingStepId;
  title: string;
  description: string;
  href: string;
  complete: boolean;
};

export type OnboardingProgress = {
  steps: OnboardingStep[];
  completedCount: number;
  totalCount: number;
  allComplete: boolean;
};

async function countSentEmails(userId: string) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    const { countSentEmailLogsForUser } = await import("@/lib/local-store");
    return countSentEmailLogsForUser(userId, new Date(0));
  }

  try {
    const result = await pool.query(
      'SELECT COUNT(*)::int AS count FROM "EmailLog" WHERE "userId" = $1 AND status = $2',
      [userId, "SENT"]
    );
    return Number(result.rows[0]?.count || 0);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return 0;
    }
    throw error;
  }
}

export async function getOnboardingProgress(user: CurrentUser): Promise<OnboardingProgress> {
  const [compliance, smtpAccounts, suppressionCount, sentCount] = await Promise.all([
    getComplianceProfile(user.id),
    listSmtpAccountsByUserId(user.id),
    countSuppressionsForUser(user.id),
    countSentEmails(user.id)
  ]);

  const emailVerified =
    Boolean(compliance?.emailVerifiedAt) || !compliance?.requiresEmailVerification;
  const smtpConnected = smtpAccounts.length > 0;
  const primaryFrom = smtpAccounts[0]?.fromEmail ?? null;

  let domainOk = false;
  if (smtpConnected && primaryFrom) {
    const health = await checkDomainHealth({ fromEmail: primaryFrom });
    domainOk = health.status === "healthy" || health.status === "warning";
  }

  const steps: OnboardingStep[] = [
    {
      id: "verify_email",
      title: "Verify your email",
      description: "Confirm your account email before high-volume sending.",
      href: "/dashboard",
      complete: emailVerified
    },
    {
      id: "connect_smtp",
      title: "Connect Gmail",
      description: "Link the Gmail inbox you will send from.",
      href: "/inboxes",
      complete: smtpConnected
    },
    {
      id: "domain_health",
      title: "Validate domain health",
      description: "Check SPF, DKIM, and DMARC for your sending domain.",
      href: "/deliverability",
      complete: domainOk
    },
    {
      id: "suppression_list",
      title: "Upload suppression list",
      description: "Add opt-outs and do-not-contact addresses.",
      href: "/deliverability",
      complete: suppressionCount > 0
    },
    {
      id: "test_campaign",
      title: "Send a test campaign",
      description: "Complete at least one successful send to confirm delivery.",
      href: "/campaigns/new",
      complete: sentCount > 0
    }
  ];

  const completedCount = steps.filter((step) => step.complete).length;

  return {
    steps,
    completedCount,
    totalCount: steps.length,
    allComplete: completedCount === steps.length
  };
}
