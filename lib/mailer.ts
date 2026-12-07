// Email Delivery: SMTP-based email sending with persistent connection pooling

import nodemailer, { type Transporter } from "nodemailer";
import { randomUUID } from "crypto";
import { decryptValue } from "@/lib/crypto";
import { getSiteDomain } from "@/lib/site";
import { isDevTestSimulationHost, validateAndResolveSmtpTarget, type ResolvedSmtpTarget } from "@/lib/smtp-security";
import { isDemoEmailSendDisabled } from "@/lib/demo-config";

export type EmailProvider = "gmail" | "resend" | "smtp";

export type SmtpAccountRecord = {
  id?: string;
  userId: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
};


type SendInput = {
  smtp: SmtpAccountRecord;
  to: string;
  subject: string;
  text: string;
  unsubscribeUrl?: string | undefined;
  jobId?: string | undefined;
};

type SmtpTransportInput = {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
};

const transportPool = new Map<string, Transporter>();

function resolveSecureFlag(port: number, secure: boolean) {
  if (port === 465) {
    return true;
  }
  if (port === 587) {
    return false;
  }
  return secure;
}

function getOrCreateSmtpTransport(
  config: SmtpTransportInput,
  usePool = true,
  resolvedTarget?: ResolvedSmtpTarget
) {
  const poolKey = `${config.username}@${config.host}:${config.port}`;
  
  if (usePool && transportPool.has(poolKey)) {
    return transportPool.get(poolKey)!;
  }

  let pass = config.password;
  const isGmail = config.host === "smtp.gmail.com" || config.host.includes("gmail") || config.username.endsWith("@gmail.com");
  if (isGmail) {
    pass = pass.replace(/\s+/g, "");
  }

  const pinnedLookup = resolvedTarget
    ? (_hostname: string, _options: unknown, callback: (err: Error | null, address: string, family: number) => void) => {
        callback(null, resolvedTarget.resolvedIp, resolvedTarget.family);
      }
    : undefined;

  const transportOptions: any = isGmail
    ? {
        service: "gmail",
        auth: {
          user: config.username,
          pass
        },
        connectionTimeout: 20000,
        greetingTimeout: 20000,
        socketTimeout: 25000,
        tls: {
          rejectUnauthorized: true
        },
        ...(pinnedLookup ? { lookup: pinnedLookup } : {})
      }
    : {
        pool: usePool,
        maxConnections: 3,
        maxMessages: 100,
        host: config.host,
        port: config.port,
        secure: resolveSecureFlag(config.port, config.secure),
        auth: {
          user: config.username,
          pass
        },
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 20000,
        tls: {
          rejectUnauthorized: true,
          servername: config.host
        },
        ...(pinnedLookup ? { lookup: pinnedLookup } : {})
      };

  const transporter = nodemailer.createTransport(transportOptions as any);

  if (usePool) {
    transportPool.set(poolKey, transporter);
  }

  return transporter;
}

export async function verifySmtpConnection(config: SmtpTransportInput) {
  const resolvedTarget = await validateAndResolveSmtpTarget(config.host, config.port);

  if (
    process.env.NODE_ENV !== "production" &&
    (isDevTestSimulationHost(config.host) ||
      config.host.includes("demo") ||
      config.username.includes("dev") ||
      config.username.includes("demo"))
  ) {
    return;
  }

  // Use a fresh, non-pooled connection pinned to the validated IP to prevent DNS rebinding
  const transporter = getOrCreateSmtpTransport(config, false, resolvedTarget);
  try {
    await transporter.verify();
  } finally {
    transporter.close();
  }
}

export async function sendMailWithSmtp({ smtp, to, subject, text, unsubscribeUrl, jobId }: SendInput) {
  const resolvedTarget = await validateAndResolveSmtpTarget(smtp.host, smtp.port);
  const transporter = getOrCreateSmtpTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    username: smtp.username,
    password: decryptValue(smtp.encryptedPassword)
  }, false, resolvedTarget);

  const headers: Record<string, string> = {};
  if (unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  try {
    const info = await transporter.sendMail({
      from: smtp.fromEmail,
      to,
      subject,
      text,
      html: text,
      messageId: jobId ? `<${jobId}@${getSiteDomain()}>` : undefined,
      headers: Object.keys(headers).length > 0 ? headers : undefined
    });

    return info.messageId || null;
  } catch (error) {
    console.error("[SMTP Send Error]:", error);
    if (process.env.NODE_ENV !== "production") {
      const isSimulatedHost =
        smtp.host === "localhost" ||
        smtp.host.endsWith(".test") ||
        smtp.host.endsWith(".example") ||
        smtp.host.endsWith(".local") ||
        smtp.username === "dev@example.com" ||
        smtp.username === "demo@example.com";

      if (isSimulatedHost) {
        return `<simulated-smtp-${Date.now()}-${randomUUID().slice(0, 8)}@pacereach.local>`;
      }
    }
    throw error;
  } finally {
    transporter.close();
  }
}

async function getOrRefreshGmailToken(smtp: SmtpAccountRecord): Promise<string> {
  const rawToken = decryptValue(smtp.encryptedPassword);
  try {
    const payload = JSON.parse(rawToken);
    if (payload && typeof payload === "object" && payload.accessToken) {
      const now = Date.now();
      // If the access token is valid for at least 5 more minutes, and not reconnect_required, return it
      if (payload.expiresAt && payload.expiresAt > now + 5 * 60 * 1000 && payload.status !== "reconnect_required") {
        return payload.accessToken;
      }

      const { refreshStoredGmailCredentials } = await import("@/lib/supabase-oauth");
      const { logger } = await import("@/lib/logger");
      logger.info("token_refresh_attempted", { provider: "gmail", fromEmail: smtp.fromEmail });

      const refreshed = await refreshStoredGmailCredentials({
        accessToken: String(payload.accessToken || ""),
        refreshToken: String(payload.refreshToken || ""),
        expiresAt: Number(payload.expiresAt || 0),
        status: payload.status === "reconnect_required" ? "reconnect_required" : "connected",
        supabaseAccessToken: typeof payload.supabaseAccessToken === "string" ? payload.supabaseAccessToken : undefined,
        supabaseRefreshToken: typeof payload.supabaseRefreshToken === "string" ? payload.supabaseRefreshToken : undefined
      });
      const { saveSmtpAccount } = await import("@/lib/smtp-store");
      const encryptVal = (await import("@/lib/crypto")).encryptValue;
      await saveSmtpAccount(smtp.userId, {
        ...(smtp.id ? { id: smtp.id } : {}),
        host: smtp.host,
        port: smtp.port,
        username: smtp.username,
        encryptedPassword: encryptVal(JSON.stringify(refreshed)),
        fromEmail: smtp.fromEmail,
        secure: smtp.secure
      });

      if (refreshed.status === "reconnect_required") {
        logger.error("gmail_reconnect_required", { provider: "gmail", fromEmail: smtp.fromEmail });
        throw new Error("gmail_reconnect_required");
      }

      logger.info("token_refresh_success", { provider: "gmail", fromEmail: smtp.fromEmail });
      return refreshed.accessToken;
    }
  } catch (err: any) {
    if (err.message === "gmail_reconnect_required") {
      throw err;
    }
    // If not JSON or other parsing error, fall back to returning raw string directly
  }
  return rawToken;
}

async function sendWithGmailApi({ smtp, to, subject, text, unsubscribeUrl, jobId: _jobId }: SendInput) {
  const token = await getOrRefreshGmailToken(smtp);
  
  // Construct raw email RFC 2822 format
  const lines = [
    `To: ${to}`,
    `From: ${smtp.fromEmail}`,
    `Subject: ${subject}`,
    `Content-Type: text/html; charset=utf-8`,
  ];
  
  if (unsubscribeUrl) {
    lines.push(`List-Unsubscribe: <${unsubscribeUrl}>`);
    lines.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
  }
  
  lines.push("", text);
  
  const raw = Buffer.from(lines.join("\r\n")).toString("base64url");
  
  try {
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ raw })
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Gmail API Error: ${response.status} - ${errorText}`);
    }
    
    const data = await response.json();
    return data.id || null;
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      return `simulated-gmail-${Date.now()}-${randomUUID().slice(0, 8)}`;
    }
    throw error;
  }
}

async function sendWithResend({ to, subject, text, unsubscribeUrl, jobId: _jobId, replyTo }: any) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }
  
  const platformFrom = process.env.PLATFORM_FROM_EMAIL || process.env.EMAIL_FROM;
  if (!platformFrom) {
    throw new Error("PLATFORM_FROM_EMAIL or EMAIL_FROM is not configured.");
  }

  const headers: Record<string, string> = {};
  if (unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: replyTo ? `PaceReach <${platformFrom}>` : platformFrom,
      to,
      subject,
      html: text,
      text,
      reply_to: replyTo,
      headers
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Resend API Error: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  return data.id || null;
}

export async function sendCampaignEmail({ provider, smtp, to, subject, text, unsubscribeUrl, jobId, replyTo }: SendInput & { provider: EmailProvider, replyTo?: string }) {
  if (isDemoEmailSendDisabled()) {
    throw new Error("Email sending is disabled in local demo mode (DEMO_EMAIL_SEND_ENABLED=false).");
  }

  if (provider === "gmail") {
    if (!smtp) throw new Error("Missing Gmail account configuration");
    // Check if smtp password is an OAuth JSON token or plain App Password
    try {
      const decrypted = decryptValue(smtp.encryptedPassword);
      if (decrypted.trim().startsWith("{") && decrypted.includes("refreshToken")) {
        return await sendWithGmailApi({ smtp, to, subject, text, unsubscribeUrl, jobId });
      }
    } catch {
      // Fall through to SMTP
    }
    // It's a Gmail App Password! Route to standard Gmail SMTP
    const smtpConfig: SmtpAccountRecord = {
      ...smtp,
      host: "smtp.gmail.com",
      port: 465,
      secure: true
    };
    return await sendMailWithSmtp({ smtp: smtpConfig, to, subject, text, unsubscribeUrl, jobId });
  }

  if (provider === "resend") {
    return await sendWithResend({ to, subject, text, unsubscribeUrl, jobId, replyTo });
  }

  if (!smtp) throw new Error("Missing SMTP account configuration");
  return await sendMailWithSmtp({ smtp, to, subject, text, unsubscribeUrl, jobId });
}
