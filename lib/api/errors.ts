/**
 * lib/api/errors.ts
 *
 * Public API error utilities — re-exports the full error system from lib/error-core
 * and adds the specific helpers requested for cleaner route-level usage.
 *
 * Import from here in API route files:
 *   import { withApiErrorHandler, AppError, appErrors, isAppError } from "@/lib/api/errors";
 */

import { NextResponse } from "next/server";
import {
  AppError,
  normalizeError as _normalizeError,
} from "@/lib/error-core";

// Re-export everything from the canonical error system
export {
  AppError,
  ValidationError,
  AuthError,
  DatabaseError,
  ExternalServiceError,
  appErrors,
  normalizeError,
  withApiErrorHandling,
  errorResponse,
  type AppErrorCode,
  type ErrorCategory,
  type ErrorSeverity,
} from "@/lib/error-core";

/**
 * Type guard — returns true if the error is an AppError instance.
 */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Converts any error to a NextResponse with a JSON body.
 * Never returns HTML. Never exposes stack traces in production.
 *
 * Behavior:
 * - AppError → uses its status code and (if exposeMessage) its message
 * - RuntimeEnvValidationError → 500 { error: "Server configuration error" }
 * - Unknown errors → 500 { error: "Internal server error" }
 *
 * Note: this is a simplified version for use without a Request object.
 * For route handlers, prefer withApiErrorHandler (which has access to the Request).
 */
export function toApiErrorResponse(error: unknown): NextResponse {
  const appError = _normalizeError(error);

  // Log server-side (full error, never sent to client)
  console.error(JSON.stringify({
    level: "error",
    message: "api.error",
    code: appError.code,
    status: appError.status,
    rawError: error instanceof Error ? error.message : String(error),
    ...(error instanceof Error && error.stack ? { stack: error.stack } : {})
  }));

  const isInternal = appError.status >= 500;
  const safeMessage = isInternal
    ? (appError.exposeMessage ? appError.message : "Internal server error")
    : appError.message;

  return NextResponse.json(
    { error: safeMessage },
    { status: appError.status }
  );
}

/**
 * Wraps a route handler to catch all errors and return clean JSON responses.
 *
 * Usage:
 *   export const GET = withApiErrorHandler(async (req: Request) => {
 *     // route logic
 *   });
 *
 * This is an alias for withApiErrorHandling from error-core, re-exported
 * under the name requested in the spec for consistency.
 */
export { withApiErrorHandling as withApiErrorHandler } from "@/lib/error-core";
