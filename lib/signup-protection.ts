import { logger } from "@/lib/logger";
import { getClientIp } from "@/lib/rate-limit";
import { getRuntimeEnv, isTurnstileEnabled } from "@/lib/env";

const SIGNUP_MIN_FORM_AGE_MS = 1_500;
let hasLoggedBypass = false;

async function verifyTurnstileToken(token: string | null | undefined, remoteip: string) {
  const env = getRuntimeEnv();

  if (!isTurnstileEnabled(env)) {
    if (!hasLoggedBypass) {
      logger.warn("auth.signup.turnstile_bypassed", {
        message: "WARNING: Turnstile protection disabled in production via DISABLE_TURNSTILE=true"
      });
      hasLoggedBypass = true;
    }
    return { ok: true, mode: "disabled" as const };
  }

  const secret = env.TURNSTILE_SECRET_KEY?.trim();

  if (env.NODE_ENV !== "production" && !secret) {
    if (!hasLoggedBypass) {
      logger.warn("auth.signup.turnstile_bypassed", {
        message: "Turnstile verification disabled in development mode (keys missing)."
      });
      hasLoggedBypass = true;
    }
    return { ok: true, mode: "disabled" as const };
  }

  if (!token?.trim()) {
    return { ok: false, mode: "error" as const, reason: "missing_captcha_token" };
  }

  if (!secret) {
    // Should be caught by env validation at startup in production
    return { ok: false, mode: "error" as const, reason: "missing_secret" };
  }

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      secret,
      response: token,
      remoteip
    })
  });

  const payload = (await response.json()) as {
    success?: boolean;
    "error-codes"?: string[];
  };

  return {
    ok: payload.success === true,
    mode: "turnstile" as const,
    errors: payload["error-codes"] ?? []
  };
}

export async function verifySignupProtection(input: {
  request: Request;
  startedAt?: number | null;
  honeypot?: string | null | undefined;
  captchaToken?: string | null | undefined;
}) {
  const clientIp = getClientIp(input.request);
  const formAgeMs = input.startedAt ? Date.now() - input.startedAt : 0;

  if (input.honeypot && input.honeypot.trim().length > 0) {
    logger.warn("auth.signup.bot_rejected", {
      reason: "honeypot_filled",
      clientIp
    });
    return {
      ok: false,
      message: "Signup blocked"
    };
  }

  if (input.startedAt && formAgeMs < SIGNUP_MIN_FORM_AGE_MS) {
    logger.warn("auth.signup.bot_rejected", {
      reason: "submitted_too_fast",
      clientIp,
      formAgeMs
    });
    return {
      ok: false,
      message: "Signup blocked"
    };
  }

  const verification = await verifyTurnstileToken(input.captchaToken, clientIp);
  if (!verification.ok) {
    if (verification.reason === "missing_captcha_token") {
      logger.warn("auth.signup.bot_rejected", {
        reason: "missing_captcha_token",
        clientIp
      });
      return {
        ok: false,
        message: "Signup verification required",
        code: "CAPTCHA_TOKEN_MISSING"
      };
    }

    logger.warn("auth.signup.bot_rejected", {
      reason: "captcha_failed",
      clientIp,
      errors: verification.errors ?? []
    });
    return {
      ok: false,
      message: "Signup verification failed",
      code: "CAPTCHA_VERIFICATION_FAILED"
    };
  }

  return {
    ok: true
  };
}
