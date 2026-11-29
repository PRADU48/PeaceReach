import { decryptValue } from "@/lib/crypto";
import type { EmailProvider } from "@/lib/mailer";
import { ALLOWED_SMTP_PORTS } from "@/lib/smtp-security";
import type { SmtpAccountRecord } from "@/lib/smtp-store";

export type AccountEligibilityResult = {
  eligible: boolean;
  provider: EmailProvider;
  reason?: "gmail_reconnect_required" | "unsupported_provider" | "invalid_smtp_credentials";
};

export function resolveEmailProvider(host: string): EmailProvider {
  const normalized = (host || "").trim().toLowerCase();
  if (normalized === "gmail" || normalized === "gmail-api") {
    return "gmail";
  }
  if (normalized === "resend" || normalized === "pacereach-resend") {
    return "resend";
  }
  return "smtp";
}

export function validateSendingAccountEligibility(
  account: Pick<SmtpAccountRecord, "host" | "port" | "username" | "encryptedPassword" | "fromEmail">
): AccountEligibilityResult {
  const provider = resolveEmailProvider(account.host);

  if (provider === "resend") {
    return {
      eligible: false,
      provider,
      reason: "unsupported_provider"
    };
  }

  if (provider === "gmail") {
    try {
      const decrypted = decryptValue(account.encryptedPassword);
      const payload = JSON.parse(decrypted) as { refreshToken?: unknown; status?: unknown };
      if (typeof payload.refreshToken !== "string" || payload.refreshToken.trim().length === 0) {
        return { eligible: false, provider, reason: "gmail_reconnect_required" };
      }
      if (payload.status === "reconnect_required" || payload.status === "disconnected") {
        return { eligible: false, provider, reason: "gmail_reconnect_required" };
      }
      return { eligible: true, provider };
    } catch {
      return { eligible: false, provider, reason: "gmail_reconnect_required" };
    }
  }

  const host = (account.host || "").trim();
  const username = (account.username || "").trim();
  const fromEmail = (account.fromEmail || "").trim();

  if (!host || !username || !fromEmail || !ALLOWED_SMTP_PORTS.has(account.port)) {
    return {
      eligible: false,
      provider,
      reason: "invalid_smtp_credentials"
    };
  }

  try {
    const decryptedPassword = decryptValue(account.encryptedPassword);
    if (!decryptedPassword || decryptedPassword.trim().length === 0) {
      return {
        eligible: false,
        provider,
        reason: "invalid_smtp_credentials"
      };
    }
    return { eligible: true, provider };
  } catch {
    return {
      eligible: false,
      provider,
      reason: "invalid_smtp_credentials"
    };
  }
}

export function filterEligibleSendingAccounts<
  T extends Pick<SmtpAccountRecord, "host" | "port" | "username" | "encryptedPassword" | "fromEmail">
>(accounts: T[]) {
  const eligibleAccounts: T[] = [];
  let hasGmailReconnectRequired = false;
  let hasUnsupportedOrInvalid = false;

  for (const account of accounts) {
    const check = validateSendingAccountEligibility(account);
    if (check.eligible) {
      eligibleAccounts.push(account);
    } else if (check.reason === "gmail_reconnect_required") {
      hasGmailReconnectRequired = true;
    } else {
      hasUnsupportedOrInvalid = true;
    }
  }

  return {
    eligibleAccounts,
    hasGmailReconnectRequired,
    hasUnsupportedOrInvalid
  };
}
