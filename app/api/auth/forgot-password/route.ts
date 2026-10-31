import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordSecurityEvent } from "@/lib/auth-session-store";
import { getRequestId } from "@/lib/request-context";
import { getClientIp, checkRateLimits } from "@/lib/rate-limit";
import { createPasswordResetToken, getUserByEmail } from "@/lib/local-store";
import { isTransactionalEmailConfigured, sendTransactionalEmail } from "@/lib/transactional-mail";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordMetric } from "@/lib/telemetry";
import { rejectOversizedPayload } from "@/lib/request-guards";

const forgotPasswordSchema = z.object({
  email: z.string().email()
});

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const payloadTooLargeResponse = rejectOversizedPayload(request, {
    maxBytes: 8 * 1024,
    error: "Reset payload too large"
  });
  if (payloadTooLargeResponse) {
    return payloadTooLargeResponse;
  }

  const ip = getClientIp(request);
  const rateLimit = await checkRateLimits([
    {
      key: `forgot-password:ip:${ip}`,
      limit: 5,
      windowMs: 15 * 60 * 1000
    },
    {
      key: `forgot-password:burst:${ip}`,
      limit: 3,
      windowMs: 5 * 60 * 1000
    }
  ]);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many reset requests. Try again later." },
      {
        status: 429,
        headers: {
          ...buildSecurityHeaders(request),
          "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000))
        }
      }
    );
  }

  try {
    const body = await request.json();
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email address" }, { status: 400, headers: buildSecurityHeaders(request) });
    }

    const email = parsed.data.email.toLowerCase();
    const emailRateLimit = await checkRateLimits([
      {
        key: `forgot-password:user:${email}`,
        limit: 5,
        windowMs: 30 * 60 * 1000
      }
    ]);
    if (!emailRateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many reset requests. Try again later." },
        {
          status: 429,
          headers: {
            ...buildSecurityHeaders(request),
            "Retry-After": String(Math.ceil(emailRateLimit.retryAfterMs / 1000))
          }
        }
      );
    }

    const user = await getUserByEmail(email);
    const isProduction = process.env.NODE_ENV === "production";
    const transactionalEmailConfigured = isTransactionalEmailConfigured();

    if (isProduction && !transactionalEmailConfigured) {
      return NextResponse.json(
        { error: "Password reset email is not configured on this deployment." },
        { status: 500, headers: buildSecurityHeaders(request) }
      );
    }

    if (user) {
      const resetToken = await createPasswordResetToken(user.id);
      const appUrl = process.env.APP_URL?.startsWith("http")
        ? process.env.APP_URL
        : "http://localhost:3000";
      const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;

      if (transactionalEmailConfigured) {
        await sendTransactionalEmail({
          to: user.email,
          subject: "Reset your PaceReach password",
          text: `Reset your PaceReach password using this link: ${resetUrl}\n\nThis link expires in 30 minutes.`,
          html: `<p>Reset your PaceReach password:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>This link expires in 30 minutes.</p>`
        });
        await recordMetric({
          category: "auth",
          name: "password.reset.requested",
          tags: { userId: user.id },
          request
        });
      } else {
        console.warn("Transactional email is not configured. Development reset URL:", resetUrl);
        return NextResponse.json(
          {
            ok: true,
            message: "Transactional email is not configured in this environment. Use the reset URL directly.",
            resetUrl
          },
          { headers: buildSecurityHeaders(request) }
        );
      }
    }

    return NextResponse.json(
      {
        ok: true,
        message: "If that account exists, a reset link has been sent."
      },
      { headers: buildSecurityHeaders(request) }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Forgot password failed";
    await recordSecurityEvent({
      eventType: "auth.password_reset.error",
      severity: "error",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      requestId: getRequestId(request),
      metadata: { message }
    });
    return NextResponse.json({ error: message }, { status: 500, headers: buildSecurityHeaders(request) });
  }
}

export const POST = withApiErrorHandling(POSTHandler);
