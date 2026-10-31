import { NextResponse } from "next/server";
import { buildSecurityHeaders } from "@/lib/security";
import { logger } from "@/lib/logger";
import { applyRequestContextHeaders, getRequestContext } from "@/lib/request-context";
import { recordAppErrorEvent } from "@/lib/error-events";
import { recordPerfEvent } from "@/lib/perf-observability";
import { verifyAuthToken } from "@/lib/auth";

function getCookieFromRequest(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`(^|;)\\s*${name}\\s*=\\s*([^;]+)`));
  return match && match[2] !== undefined ? decodeURIComponent(match[2]) : null;
}

function getUserIdFromRequest(request: Request): string | null {
  try {
    const token =
      getCookieFromRequest(request, "pacereach_session_v2") ||
      getCookieFromRequest(request, "pacereach_token") ||
      getCookieFromRequest(request, "pacereach_session");
    if (!token) return null;
    const decoded = verifyAuthToken(token);
    return decoded ? decoded.userId : null;
  } catch {
    return null;
  }
}

export type ErrorSeverity = "info" | "warning" | "error" | "critical";
export type ErrorCategory = "validation" | "auth" | "permission" | "rate_limit" | "upstream" | "database" | "queue" | "email" | "system";

export type AppErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "CSRF_REJECTED"
  | "VALIDATION_ERROR"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_UNAVAILABLE"
  | "DATABASE_UNAVAILABLE"
  | "DATABASE_ERROR"
  | "QUEUE_ERROR"
  | "EMAIL_DELIVERY_FAILED"
  | "BILLING_PROVIDER_NOT_CONFIGURED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

const DEFAULT_SAFE_MESSAGE = "Something went wrong. Please try again.";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly category: ErrorCategory;
  readonly severity: ErrorSeverity;
  readonly isOperational: boolean;
  readonly retryable: boolean;
  readonly exposeMessage: boolean;
  readonly details: Record<string, unknown> | undefined;

  constructor(input: {
    code: AppErrorCode;
    status: number;
    category: ErrorCategory;
    message: string;
    severity?: ErrorSeverity;
    isOperational?: boolean;
    retryable?: boolean;
    exposeMessage?: boolean;
    details?: Record<string, unknown> | undefined;
  }) {
    super(input.message);
    this.name = this.constructor.name;
    this.code = input.code;
    this.status = input.status;
    this.category = input.category;
    this.severity = input.severity ?? "error";
    this.isOperational = input.isOperational ?? true;
    this.retryable = input.retryable ?? false;
    this.exposeMessage = input.exposeMessage ?? true;
    this.details = input.details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string = "Invalid request", details?: Record<string, unknown>) {
    super({
      code: "VALIDATION_ERROR",
      status: 400,
      category: "validation",
      message,
      severity: "warning",
      exposeMessage: true,
      details,
    });
  }
}

export class AuthError extends AppError {
  constructor(message: string = "Authentication required", code: AppErrorCode = "UNAUTHORIZED") {
    super({
      code,
      status: code === "FORBIDDEN" ? 403 : 401,
      category: code === "FORBIDDEN" ? "permission" : "auth",
      message,
      severity: "warning",
      exposeMessage: true,
    });
  }
}

export class DatabaseError extends AppError {
  constructor(message: string = "Service temporarily unavailable", retryable: boolean = true) {
    super({
      code: "DATABASE_ERROR",
      status: 503,
      category: "database",
      message,
      severity: "error",
      isOperational: true,
      retryable,
      exposeMessage: true,
    });
  }
}

export class ExternalServiceError extends AppError {
  constructor(message: string = "External service unavailable", retryable: boolean = true) {
    super({
      code: "UPSTREAM_UNAVAILABLE",
      status: 502,
      category: "upstream",
      message,
      severity: "error",
      isOperational: true,
      retryable,
      exposeMessage: true,
    });
  }
}

function fromStatus(status: number, message: string): AppError {
  if (status === 400) return new ValidationError(message || "Invalid request");
  if (status === 401) return new AuthError(message || "Authentication required", "UNAUTHORIZED");
  if (status === 403) return new AuthError(message || "Access denied", "FORBIDDEN");
  if (status === 404) return appErrors.notFound(message || "Not found");
  if (status === 409) return appErrors.conflict(message || "Conflict");
  if (status === 413) return appErrors.payloadTooLarge(message || "Payload too large");
  if (status === 429) return appErrors.rateLimited(message || "Too many requests. Try again later.");
  if (status === 502 || status === 504) return new ExternalServiceError(message || "Service temporarily unavailable", true);
  if (status === 503) return appErrors.unavailable(message || "Service temporarily unavailable", true);
  return appErrors.internal(message || DEFAULT_SAFE_MESSAGE);
}

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const message = error instanceof Error ? error.message : String(error);
  const maybeCode = (error as { code?: string } | null)?.code;

  // Environment validation errors must never leak internal configuration details to clients.
  // This check is placed at the top so that environment errors containing "validation" in their message or class name
  // are not mistakenly classified as client-side request validation errors.
  if (
    (error instanceof Error && error.name === "RuntimeEnvValidationError") ||
    /environment validation failed|RuntimeEnvValidationError/i.test(message)
  ) {
    return new AppError({
      code: "INTERNAL_ERROR",
      status: 500,
      category: "system",
      message: "Server configuration error",
      exposeMessage: false,
      severity: "critical",
      isOperational: false
    });
  }

  if (error instanceof SyntaxError && /json/i.test(message)) {
    return new ValidationError("Request body is not valid JSON.");
  }
  if (/zod|validation|invalid payload/i.test(message)) {
    return new ValidationError("Invalid request");
  }
  if (/csrf/i.test(message)) {
    return new AppError({ code: "CSRF_REJECTED", status: 403, category: "permission", message: "CSRF validation failed", severity: "warning" });
  }
  if (/jwt|token|session|auth/i.test(message)) {
    return new AuthError("Session expired");
  }
  if (
    maybeCode &&
    ["53300", "57P01", "57P03", "08000", "08006", "EMAXCONNSESSION", "DB_UNAVAILABLE", "DB_CIRCUIT_OPEN"].includes(maybeCode)
  ) {
    return new AppError({ code: "DATABASE_UNAVAILABLE", status: 503, category: "database", message: "Database temporarily unavailable", retryable: maybeCode !== "EMAXCONNSESSION", severity: "critical" });
  }
  if (/EMAXCONNSESSION|max clients reached|max clients are limited to pool_size/i.test(message)) {
    return new AppError({ code: "DATABASE_UNAVAILABLE", status: 503, category: "database", message: "Database temporarily unavailable", retryable: false, severity: "critical" });
  }
  if (maybeCode && ["23505"].includes(maybeCode)) {
    return appErrors.conflict("Resource already exists");
  }
  if (/database|prisma|drizzle|postgres|connection|supabase/i.test(message)) {
    return new DatabaseError("Service temporarily unavailable");
  }
  if (/timeout|fetch|network|upstream|resend|smtp dispatch/i.test(message)) {
    return new ExternalServiceError("Service temporarily unavailable");
  }

  return appErrors.internal();
}

function toSafePayload(appError: AppError, requestId: string) {
  const isInternal = appError.status >= 500 || appError.code === "INTERNAL_ERROR";
  const exposeOperationalServerError =
    appError.code === "BILLING_PROVIDER_NOT_CONFIGURED" && appError.exposeMessage;
  const safeCode = isInternal && !exposeOperationalServerError ? "INTERNAL_SERVER_ERROR" : appError.code;
  const safeMessage = isInternal && !exposeOperationalServerError
    ? DEFAULT_SAFE_MESSAGE
    : (appError.exposeMessage ? appError.message : DEFAULT_SAFE_MESSAGE);

  const payload: Record<string, unknown> = {
    success: false,
    error: {
      code: safeCode,
      category: appError.category,
      severity: appError.severity,
      message: safeMessage,
      retryable: appError.retryable,
      requestId,
    }
  };

  if (process.env.NODE_ENV !== "production") {
    (payload.error as Record<string, unknown>).status = appError.status;
    if (appError.details) (payload.error as Record<string, unknown>).details = appError.details;
  }

  return payload;
}

async function logAndRecordAppError(request: Request, appError: AppError, originalError: unknown) {
  const context = getRequestContext(request);
  const route = new URL(request.url).pathname;
  const userId = getUserIdFromRequest(request);

  logger.error({
    message: "api.request_failed",
    route,
    method: request.method,
    requestId: context.requestId,
    traceId: context.traceId,
    correlationId: context.correlationId,
    code: appError.code,
    category: appError.category,
    status: appError.status,
    severity: appError.severity,
    retryable: appError.retryable,
    ...(userId && { userId }),
    ...(originalError instanceof Error && originalError.stack && { stack: originalError.stack }),
    ...(appError.details && { details: appError.details }),
    rawError: originalError instanceof Error ? originalError.message : String(originalError)
  });

  await recordAppErrorEvent({
    request,
    requestId: context.requestId,
    route,
    code: appError.code,
    category: appError.category,
    severity: appError.severity,
    status: appError.status,
    safeMessage: appError.exposeMessage ? appError.message : DEFAULT_SAFE_MESSAGE,
    retryable: appError.retryable,
    ...(appError.details !== undefined ? { details: appError.details } : {}),
    rawError: originalError
  });
}

export async function errorResponse(request: Request, error: unknown) {
  const appError = normalizeError(error);
  const context = getRequestContext(request);
  await logAndRecordAppError(request, appError, error);

  const response = NextResponse.json(toSafePayload(appError, context.requestId), {
    status: appError.status,
    headers: buildSecurityHeaders(request)
  });
  applyRequestContextHeaders(response.headers, request);
  return response;
}

async function normalizeLegacyErrorResponse(request: Request, response: NextResponse): Promise<NextResponse> {
  if (response.status < 400) return response;

  let payload: unknown = null;
  try {
    payload = await response.clone().json();
  } catch {
    payload = null;
  }

  if (payload && typeof payload === "object") {
    const maybePayload = payload as Record<string, unknown>;
    const maybeError = maybePayload.error;

    if (
      maybeError &&
      typeof maybeError === "object" &&
      "code" in (maybeError as Record<string, unknown>) &&
      "category" in (maybeError as Record<string, unknown>) &&
      "severity" in (maybeError as Record<string, unknown>) &&
      "requestId" in (maybeError as Record<string, unknown>)
    ) {
      return response;
    }

    const legacyMessage = typeof maybeError === "string"
      ? maybeError
      : (typeof maybePayload.message === "string" ? maybePayload.message : DEFAULT_SAFE_MESSAGE);
    const appError = fromStatus(response.status, legacyMessage);
    await logAndRecordAppError(request, appError, legacyMessage);

    const normalized = NextResponse.json(toSafePayload(appError, getRequestContext(request).requestId), {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries())
    });
    applyRequestContextHeaders(normalized.headers, request);
    return normalized;
  }

  const appError = fromStatus(response.status, DEFAULT_SAFE_MESSAGE);
  await logAndRecordAppError(request, appError, `legacy_non_json_error_response:${response.status}`);
  const normalized = NextResponse.json(toSafePayload(appError, getRequestContext(request).requestId), {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries())
  });
  applyRequestContextHeaders(normalized.headers, request);
  return normalized;
}

function applyResponseHeaders(request: Request, response: NextResponse): NextResponse {
  const headers = buildSecurityHeaders(request);
  Object.entries(headers).forEach(([key, value]) => {
    if (!response.headers.has(key)) {
      response.headers.set(key, value);
    }
  });
  applyRequestContextHeaders(response.headers, request);
  return response;
}

export function withApiErrorHandling<T extends (...args: any[]) => Promise<Response> | Response>(handler: T) {
  return async (...args: any[]): Promise<Response> => {
    const request = args[0] instanceof Request ? args[0] : null;
    const startedAt = Date.now();
    try {
      const response = await handler(...args);
      if (request) {
        const route = new URL(request.url).pathname;
        const context = getRequestContext(request);
        recordPerfEvent({
          kind: "api",
          at: new Date().toISOString(),
          route,
          method: request.method,
          status: response.status,
          durationMs: Date.now() - startedAt,
          requestId: context.requestId
        });
      }
      if (response instanceof NextResponse && request) {
        const withHeaders = applyResponseHeaders(request, response);
        return normalizeLegacyErrorResponse(request, withHeaders);
      }
      return response;
    } catch (error) {
      if (request) {
        const route = new URL(request.url).pathname;
        const context = getRequestContext(request);
        recordPerfEvent({
          kind: "api",
          at: new Date().toISOString(),
          route,
          method: request.method,
          status: 500,
          durationMs: Date.now() - startedAt,
          requestId: context.requestId
        });
      }
      if (request) {
        return errorResponse(request, error);
      }
      logger.error({ message: "unhandled_route_error", error });
      return NextResponse.json({ success: false, error: { code: "INTERNAL_SERVER_ERROR", category: "system", severity: "critical", message: DEFAULT_SAFE_MESSAGE, requestId: crypto.randomUUID() } }, { status: 500 });
    }
  };
}

export const appErrors = {
  badRequest: (message: string, details?: Record<string, unknown>) => new ValidationError(message, details),
  unauthorized: (message = "Authentication required.") => new AuthError(message, "UNAUTHORIZED"),
  forbidden: (message = "You do not have permission to perform this action.") => new AuthError(message, "FORBIDDEN"),
  notFound: (message: string) => new AppError({ code: "NOT_FOUND", status: 404, category: "validation", message, severity: "info" }),
  conflict: (message: string) => new AppError({ code: "CONFLICT", status: 409, category: "validation", message, severity: "warning" }),
  rateLimited: (message = "Too many requests. Try again later.") => new AppError({ code: "RATE_LIMITED", status: 429, category: "rate_limit", message, severity: "warning" }),
  payloadTooLarge: (message = "Payload too large") => new AppError({ code: "PAYLOAD_TOO_LARGE", status: 413, category: "validation", message, severity: "warning" }),
  queueError: (message = "Queue processing failed", retryable = true) => new AppError({ code: "QUEUE_ERROR", status: 503, category: "queue", message, severity: "error", retryable }),
  emailDeliveryFailed: (message = "Email delivery failed", retryable = true) => new AppError({ code: "EMAIL_DELIVERY_FAILED", status: 502, category: "email", message, severity: "error", retryable }),
  billingProviderNotConfigured: (missingEnvVars: string[], message = "Billing provider is not configured") => new AppError({
    code: "BILLING_PROVIDER_NOT_CONFIGURED",
    status: 503,
    category: "upstream",
    message,
    severity: "error",
    retryable: false,
    exposeMessage: true,
    details: { missingEnvVars }
  }),
  internal: (message = "Unexpected server error") => new AppError({ code: "INTERNAL_ERROR", status: 500, category: "system", message, exposeMessage: false, severity: "critical", isOperational: false }),
  unavailable: (message: string, retryable = true) => new AppError({ code: "SERVICE_UNAVAILABLE", status: 503, category: "system", message, retryable, exposeMessage: false, severity: "critical" })
};
