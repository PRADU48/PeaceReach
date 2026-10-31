/**
 * Part 7 — Centralized Sentry wrapper with automatic PII/payment data redaction.
 *
 * ALL Sentry captures in the billing/payment subsystem MUST go through this
 * module.  Direct `import("@sentry/nextjs")` calls are banned in billing code.
 *
 * Redacted fields:
 *   - Razorpay payment signatures
 *   - Full webhook payloads (raw body)
 *   - Provider secrets / tokens
 *   - Card numbers, CVV, expiry
 */

const REDACTED = "[REDACTED]";

const SENSITIVE_KEYS = new Set([
  "signature",
  "razorpay_signature",
  "x-razorpay-signature",
  "rawBody",
  "raw_body",
  "webhook_body",
  "payment_signature",
  "secret",
  "key_secret",
  "password",
  "token",
  "authorization",
  "cookie",
  "card_number",
  "cvv",
  "expiry",
  "encryptedPassword",
  "passwordHash",
]);

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|signature|authorization|cookie|apikey|api_key|cvv|card_number|rawbody)/i;

function canCaptureSentryAtRuntime() {
  if (process.env.NODE_ENV !== "production") {
    return false;
  }

  return Boolean(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN);
}

function getGlobalSentry() {
  const anyGlobal = globalThis as typeof globalThis & {
    Sentry?: {
      captureException?: (err: unknown, context?: unknown) => void;
      captureMessage?: (message: string, context?: unknown) => void;
    };
  };
  return anyGlobal.Sentry;
}

function redactDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;

  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    // Redact anything that looks like a bearer token
    if (/^(Bearer|Basic)\s+/i.test(value)) return REDACTED;
    // Redact very long hex strings (likely signatures)
    if (/^[a-f0-9]{40,}$/i.test(value)) return REDACTED;
    return value;
  }
  if (typeof value !== "object") return value;

  if (Array.isArray(value)) {
    return value.map((item) => redactDeep(item, depth + 1));
  }

  const redacted: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key) || SENSITIVE_KEY_PATTERN.test(key)) {
      redacted[key] = REDACTED;
    } else {
      redacted[key] = redactDeep(val, depth + 1);
    }
  }
  return redacted;
}

/**
 * Redact an arbitrary object for safe Sentry logging.
 */
export function redactForSentry(data: unknown): unknown {
  return redactDeep(data);
}

/**
 * Safely capture an exception to Sentry with automatic redaction.
 */
export function safeCaptureException(
  error: unknown,
  context?: {
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
    level?: "fatal" | "error" | "warning" | "info";
  }
): void {
  if (!canCaptureSentryAtRuntime()) {
    return;
  }

  const captureContext: Record<string, unknown> = {};
  if (context?.tags) {
    captureContext.tags = context.tags;
  }
  if (context?.level) {
    captureContext.level = context.level;
  }
  if (context?.extra) {
    captureContext.extra = redactDeep(context.extra) as Record<string, unknown>;
  }

  const sentry = getGlobalSentry();
  if (sentry?.captureException) {
    sentry.captureException(error, captureContext);
  }
}

/**
 * Safely capture a message to Sentry with automatic redaction.
 */
export function safeCaptureMessage(
  message: string,
  context?: {
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
    level?: "fatal" | "error" | "warning" | "info";
  }
): void {
  if (!canCaptureSentryAtRuntime()) {
    return;
  }

  const captureContext: Record<string, unknown> = {
    level: context?.level ?? "warning"
  };
  if (context?.tags) {
    captureContext.tags = context.tags;
  }
  if (context?.extra) {
    captureContext.extra = redactDeep(context.extra) as Record<string, unknown>;
  }

  const sentry = getGlobalSentry();
  if (sentry?.captureMessage) {
    sentry.captureMessage(message, captureContext);
  }
}
