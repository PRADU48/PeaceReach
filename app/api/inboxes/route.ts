import { withApiErrorHandling } from "@/lib/error-core";
import { z } from "zod";
// SMTP Management: Configure and manage email accounts
import { NextResponse } from "next/server";
import { requireApiAccess } from "@/lib/api-access";
import { decryptValue, encryptValue } from "@/lib/crypto";
import { verifySmtpConnection } from "@/lib/mailer";
import { ALLOWED_SMTP_PORTS, validateAndResolveSmtpTarget } from "@/lib/smtp-security";
import { deleteSmtpAccountForUser, listSmtpAccountsByUserId, saveSmtpAccount } from "@/lib/smtp-store";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { enforceCsrfProtection } from "@/lib/security";


const smtpSchema = z.object({
  id: z.string().optional(),
  host: z.string().trim().min(2).max(255),
  port: z.number().int().min(1).max(65535),
  username: z.string().trim().min(2).max(255),
  password: z.string().max(255).optional().default(""),
  fromEmail: z.string().email(),
  secure: z.boolean().optional().default(true)
});

function normalizeSecureFlag(port: number, secure: boolean) {
  if (port === 465) {
    return true;
  }

  if (port === 587) {
    return false;
  }

  return secure;
}

function normalizeSmtpIdentity(host: string, username: string, fromEmail: string) {
  let normalizedHost = host.trim().toLowerCase();
  const normalizedEmail = fromEmail.trim().toLowerCase();
  const normalizedUsername = username.trim();

  if (normalizedHost === "gmail.com" || normalizedHost === "smtp.googlemail.com") {
    normalizedHost = "smtp.gmail.com";
  }

  if (normalizedHost === "smtp.gmail.com") {
    return {
      host: normalizedHost,
      username: normalizedUsername || normalizedEmail,
      fromEmail: normalizedEmail
    };
  }

  return {
    host: normalizedHost,
    username: normalizedUsername,
    fromEmail: normalizedEmail
  };
}

const GETHandler = async function GET(request: Request) {
  const access = await requireApiAccess({
    request,
    requireLegal: true,
    requirePlan: true
  });
  if (!access.ok) {
    return access.response;
  }
  const { user } = access;

  const smtpAccounts = await listSmtpAccountsByUserId(user.id);
  const smtpAccountsWithStatus = smtpAccounts.map((account) => {
    let status = "Connected";
    if (account.host === "gmail" || account.host === "gmail-api") {
      try {
        const decrypted = decryptValue(account.encryptedPassword);
        const payload = JSON.parse(decrypted);
        if (payload.status) {
          status = payload.status;
        } else if (!payload.refreshToken) {
          status = "Reconnect required";
        }
      } catch {
        status = "Disconnected";
      }
    }
    const { encryptedPassword: _encryptedPassword, ...sanitized } = account;
    return {
      ...sanitized,
      status: (account.host === "gmail" || account.host === "gmail-api") ? status : "Connected"
    };
  });

  const activePlan = getPlanById(user.currentPlanId);
  if (!activePlan) {
    return NextResponse.json({ error: "An active plan is required." }, { status: 403 });
  }

  return NextResponse.json({
    smtp: smtpAccountsWithStatus[0] ?? null,
    smtpAccounts: smtpAccountsWithStatus,
    inboxLimit: activePlan.limits.inboxes
  });
}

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

  try {
    const body = await request.json();
    const parsed = smtpSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid SMTP settings" }, { status: 400 });
    }

    const data = parsed.data;
    const secure = normalizeSecureFlag(data.port, data.secure);
    const existingAccounts = await listSmtpAccountsByUserId(user.id);
    const activePlan = getPlanById(user.currentPlanId);
    if (!activePlan) {
      return NextResponse.json({ error: "An active plan is required." }, { status: 403 });
    }
    const inboxLimit = getPlanUsageLimits(activePlan).smtpInboxLimit;
    const identity = normalizeSmtpIdentity(data.host, data.username, data.fromEmail);
    const nextFromEmail = identity.fromEmail;

    let normalizedPassword = data.password || "";
    if (identity.host === "smtp.gmail.com" || identity.host.includes("gmail")) {
      normalizedPassword = normalizedPassword.replace(/\s+/g, "");
    }

    if (identity.host !== "pacereach-resend" && identity.host !== "resend" && normalizedPassword.length < 4) {
      return NextResponse.json({ error: "Password must be at least 4 characters long" }, { status: 400 });
    }

    const duplicate = existingAccounts.find(
      (account) =>
        account.fromEmail.trim().toLowerCase() === nextFromEmail &&
        (!data.id || account.id !== data.id)
    );

    // Verify explicit ID belongs to the authenticated user (prevent cross-tenant IDOR)
    const targetAccountId = data.id || (duplicate ? duplicate.id : undefined);
    const editingAccount = targetAccountId ? existingAccounts.find((account) => account.id === targetAccountId) : null;

    if (data.id && !editingAccount) {
      return NextResponse.json({ error: "SMTP inbox not found." }, { status: 404 });
    }

    if (duplicate && !targetAccountId) {
      return NextResponse.json({ error: "This inbox is already connected." }, { status: 400 });
    }

    if (editingAccount && editingAccount.fromEmail.trim().toLowerCase() !== nextFromEmail) {
      return NextResponse.json(
        {
          error: `SMTP password update requires the same email address. Use ${editingAccount.fromEmail}.`
        },
        { status: 400 }
      );
    }

    const countedAccounts = existingAccounts.filter(
      (account) => account.host !== "resend" && account.host !== "pacereach-resend"
    );

    if (!editingAccount && identity.host !== "resend" && identity.host !== "pacereach-resend" && countedAccounts.length >= inboxLimit) {
      return NextResponse.json(
        { error: `Your plan allows only ${inboxLimit} inbox(es). Upgrade to add more.` },
        { status: 400 }
      );
    }

    if (
      identity.host !== "gmail-api" &&
      identity.host !== "gmail" &&
      identity.host !== "pacereach-resend" &&
      identity.host !== "resend"
    ) {
      if (!ALLOWED_SMTP_PORTS.has(data.port)) {
        return NextResponse.json(
          { error: "Unsupported SMTP port. Allowed ports: 25, 465, 587, 2525." },
          { status: 400 }
        );
      }

      try {
        await validateAndResolveSmtpTarget(identity.host, data.port);
      } catch (validationError) {
        const reason = validationError instanceof Error ? validationError.message : "Invalid SMTP host.";
        return NextResponse.json({ error: reason }, { status: 400 });
      }

      try {
        await verifySmtpConnection({
          host: identity.host,
          port: data.port,
          secure,
          username: identity.username,
          password: normalizedPassword
        });
      } catch (error) {
        console.error("[SMTP Error] Verification failed:", error);
        return NextResponse.json(
          { error: "Unable to verify SMTP settings. Please check your host, port, and credentials." },
          { status: 400 }
        );
      }
    }

    await saveSmtpAccount(user.id, {
      ...(targetAccountId ? { id: targetAccountId } : {}),
      host: identity.host,
      port: data.port,
      username: identity.username,
      encryptedPassword: encryptValue(normalizedPassword),
      fromEmail: nextFromEmail,
      secure
    });

    const { trackEvent } = await import("@/lib/event-tracker");
    await trackEvent("smtp_connected", user.id, { host: identity.host, fromEmail: nextFromEmail, isNew: !editingAccount });

    return NextResponse.json({
      ok: true,
      message: editingAccount ? "SMTP settings updated." : "SMTP inbox saved."
    });
  } catch (error) {
    let message = "Failed to save SMTP settings";
    if (error instanceof Error) {
      message = error.message;
    } else if (typeof error === "object" && error !== null) {
      message = JSON.stringify(error);
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

const DELETEHandler = async function DELETE(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "SMTP inbox id is required" }, { status: 400 });
  }

  const result = await deleteSmtpAccountForUser(user.id, id);
  if (!result.deleted) {
    return NextResponse.json({ error: "SMTP inbox not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}

export const GET = withApiErrorHandling(GETHandler);
export const POST = withApiErrorHandling(POSTHandler);
export const DELETE = withApiErrorHandling(DELETEHandler);
