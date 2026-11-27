import { z } from "zod";
import { NextResponse } from "next/server";
import { sendCampaignEmail } from "@/lib/mailer";
import { getRuntimeEnv } from "@/lib/env";
import { buildSecurityHeaders, timingSafeStringEqual } from "@/lib/security";
import { withApiErrorHandling } from "@/lib/error-core";

const sendSchema = z.object({
  smtp: z.object({
    host: z.string(),
    port: z.number().int().positive(),
    secure: z.boolean(),
    username: z.string(),
    encryptedPassword: z.string(),
    fromEmail: z.string().email()
  }),
  to: z.string().email(),
  subject: z.string(),
  body: z.string(),
  unsubscribeUrl: z.string().url().optional(),
  jobId: z.string().optional()
});

const POSTHandler = async function POST(request: Request) {
  const env = getRuntimeEnv();
  const authHeader = request.headers.get("Authorization");
  const hasToken = authHeader && authHeader.startsWith("Bearer ");
  const token = hasToken ? authHeader.substring(7) : "";
  const secret = env.DISPATCH_WORKER_SECRET;

  if (!secret || !hasToken || !timingSafeStringEqual(token, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: buildSecurityHeaders(request) });
  }

  const json = await request.json();
  const payload = sendSchema.parse(json);

  const isGmail = payload.smtp.host === "gmail" || payload.smtp.host === "gmail-api";
  const isResend = payload.smtp.host === "resend" || payload.smtp.host === "pacereach-resend";

  if (isResend) {
    return NextResponse.json(
      { error: "provider_not_allowed", reason: "Platform relay is not available for campaign dispatch. Connect a Gmail or custom SMTP account." },
      { status: 422, headers: buildSecurityHeaders(request) }
    );
  }

  try {
    const messageId = await sendCampaignEmail({
      provider: isGmail ? "gmail" : "smtp",
      smtp: {
        userId: "dispatch",
        host: payload.smtp.host,
        port: payload.smtp.port,
        secure: payload.smtp.secure,
        username: payload.smtp.username,
        encryptedPassword: payload.smtp.encryptedPassword,
        fromEmail: payload.smtp.fromEmail
      },
      to: payload.to,
      subject: payload.subject,
      text: payload.body,
      unsubscribeUrl: payload.unsubscribeUrl,
      jobId: payload.jobId
    });

    return NextResponse.json({ success: true, messageId }, { headers: buildSecurityHeaders(request) });
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : "";
    const isPermanentAuthError =
      msg.includes("535") ||
      msg.includes("eauth") ||
      msg.includes("invalid login") ||
      msg.includes("authentication failed") ||
      msg.includes("username and password not accepted") ||
      msg.includes("gmail_reconnect_required");

    if (isPermanentAuthError) {
      return NextResponse.json(
        { error: "smtp_auth_failed", permanent: true, reason: "SMTP authentication failed. Please verify mailbox credentials." },
        { status: 422, headers: buildSecurityHeaders(request) }
      );
    }

    throw error;
  }
};

export const POST = withApiErrorHandling(POSTHandler);
