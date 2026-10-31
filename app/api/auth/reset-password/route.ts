import { withApiErrorHandling } from "@/lib/error-core";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { markPasswordChanged } from "@/lib/auth-session-store";
import { getRequestId } from "@/lib/request-context";
import { checkRateLimits, getClientIp } from "@/lib/rate-limit";
import { consumePasswordResetToken, updateUserPassword } from "@/lib/local-store";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { rejectOversizedPayload } from "@/lib/request-guards";

const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password: z.string().min(8).max(200)
});

const POSTHandler = async function POST(request: Request) {
  const csrfResponse = enforceCsrfProtection(request);
  if (csrfResponse) {
    return csrfResponse;
  }

  const payloadTooLargeResponse = rejectOversizedPayload(request, {
    maxBytes: 12 * 1024,
    error: "Reset payload too large"
  });
  if (payloadTooLargeResponse) {
    return payloadTooLargeResponse;
  }

  const ip = getClientIp(request);
  const rateLimit = await checkRateLimits([
    {
      key: `reset-password:ip:${ip}`,
      limit: 10,
      windowMs: 15 * 60 * 1000
    },
    {
      key: `reset-password:burst:${ip}`,
      limit: 5,
      windowMs: 5 * 60 * 1000
    }
  ]);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many reset attempts. Try again later." },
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
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid reset payload" }, { status: 400, headers: buildSecurityHeaders(request) });
    }

    const reset = await consumePasswordResetToken(parsed.data.token);
    if (!reset) {
      return NextResponse.json({ error: "Reset link is invalid or expired" }, { status: 400, headers: buildSecurityHeaders(request) });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    await updateUserPassword(reset.userId, passwordHash);
    await markPasswordChanged(reset.userId, {
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      requestId: getRequestId(request)
    });

    return NextResponse.json(
      {
        ok: true,
        message: "Password updated successfully."
      },
      { headers: buildSecurityHeaders(request) }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Password reset failed";
    return NextResponse.json({ error: message }, { status: 500, headers: buildSecurityHeaders(request) });
  }
}

export const POST = withApiErrorHandling(POSTHandler);
