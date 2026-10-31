import { withApiErrorHandling } from "@/lib/error-core";
// SMTP Test: Test email sending configuration

import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { getSmtpAccountByUserId, listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { sendCampaignEmail, type EmailProvider } from "@/lib/mailer";
import { z } from "zod";
import { checkRateLimit } from "@/lib/rate-limit";
import { enforceCsrfProtection } from "@/lib/security";

const testEmailSchema = z.object({
  id: z.string().optional(),
  testEmail: z.string().email().optional()
});

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const rateLimit = await checkRateLimit({
    key: `smtp-test:${user.id}`,
    limit: 25,
    windowMs: 15 * 60 * 1000
  });
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: "Too many SMTP tests. Try again later." }, { status: 429 });
  }

  try {
    const body = await request.json();
    const parsed = testEmailSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload or email address" }, { status: 400 });
    }

    const data = parsed.data;
    const smtpAccount = data.id 
      ? (await listSmtpAccountsByUserId(user.id)).find((account) => account.id === data.id)
      : await getSmtpAccountByUserId(user.id);
    
    if (!smtpAccount) {
      return NextResponse.json({ error: "No SMTP account configured" }, { status: 400 });
    }

    const testEmail = data.testEmail || user.email;

    let provider: EmailProvider = "smtp";
    if (smtpAccount.host === "gmail" || smtpAccount.host === "gmail-api") {
      provider = "gmail";
    } else if (smtpAccount.host === "resend" || smtpAccount.host === "pacereach-resend") {
      provider = "resend";
    }

    const messageId = await sendCampaignEmail({
      provider,
      smtp: {
        userId: smtpAccount.userId,
        host: smtpAccount.host,
        port: smtpAccount.port,
        username: smtpAccount.username,
        encryptedPassword: smtpAccount.encryptedPassword,
        fromEmail: smtpAccount.fromEmail,
        secure: smtpAccount.secure,
        ...(smtpAccount.id ? { id: smtpAccount.id } : {})
      },
      to: testEmail,
      subject: "Test Email from PaceReach",
      text: `This is a test email from PaceReach.\n\nIf you received this, your email configuration is working correctly!\n\nSent at: ${new Date().toISOString()}`
    });

    return NextResponse.json({ 
      ok: true, 
      messageId,
      message: `Test email sent to ${testEmail}`,
      smtp: {
        host: smtpAccount.host,
        port: smtpAccount.port,
        username: smtpAccount.username,
        fromEmail: smtpAccount.fromEmail
      }
    });
  } catch (error) {
    console.error("[SMTP Error] Test email failed:", error);
    const message = error instanceof Error ? error.message : "Failed to send test email";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = withApiErrorHandling(POSTHandler);
