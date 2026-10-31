import { randomUUID } from "crypto";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { ErrorCategory, ErrorSeverity } from "@/lib/error-core";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

function safeErrorDetail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/Bearer\s+[a-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/re_[a-zA-Z0-9]{24,48}/g, "[REDACTED_KEY]")
    .replace(/key-[a-zA-Z0-9]{16,}/g, "[REDACTED_KEY]");
}

export async function recordAppErrorEvent(input: {
  request: Request;
  requestId: string;
  route: string;
  code: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  status: number;
  safeMessage: string;
  retryable: boolean;
  details?: Record<string, unknown>;
  rawError?: unknown;
}) {
  if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
    return;
  }

  try {
    await pool.query(
      `INSERT INTO app_error_events (
        id, request_id, route, method, code, category, severity, status, safe_message, retryable, details, raw_error, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)`,
      [
        randomUUID(),
        input.requestId,
        input.route,
        input.request.method,
        input.code,
        input.category,
        input.severity,
        input.status,
        input.safeMessage,
        input.retryable,
        JSON.stringify(input.details ?? {}),
        safeErrorDetail(input.rawError ?? "unknown"),
        new Date().toISOString()
      ]
    );
  } catch (error) {
    logger.warn("app_error_events.write_failed", {
      code: input.code,
      route: input.route,
      requestId: input.requestId,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}
