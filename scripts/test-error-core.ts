import test from "node:test";
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import {
  normalizeError,
  errorResponse,
  withApiErrorHandling
} from "../lib/error-core";
import { signAuthToken, createAuthTokenPayload } from "../lib/auth";

// Set required JWT_SECRET for test token signing and verification
process.env.JWT_SECRET = "test-only-secret-for-error-core-tests-12345678";

test("normalizeError handles SyntaxError (JSON)", () => {
  const err = new SyntaxError("Unexpected token in JSON at position 0");
  const normalized = normalizeError(err);
  assert.equal(normalized.code, "VALIDATION_ERROR");
  assert.equal(normalized.status, 400);
  assert.equal(normalized.category, "validation");
});

test("normalizeError handles zod validation patterns", () => {
  const err = new Error("zod validation failed: email is invalid");
  const normalized = normalizeError(err);
  assert.equal(normalized.code, "VALIDATION_ERROR");
  assert.equal(normalized.status, 400);
  assert.equal(normalized.category, "validation");
});

test("normalizeError maps DB connection errors safely", () => {
  const err = new Error("database connection timeout");
  const normalized = normalizeError(err);
  assert.equal(normalized.code, "DATABASE_ERROR");
  assert.equal(normalized.status, 503);
  assert.equal(normalized.category, "database");
});

test("normalizeError prevents info leakage for environment validation errors", () => {
  const envErr = new Error("RuntimeEnvValidationError: missing RAZORPAY_KEY_SECRET");
  envErr.name = "RuntimeEnvValidationError";
  const normalized = normalizeError(envErr);
  assert.equal(normalized.code, "INTERNAL_ERROR");
  assert.equal(normalized.status, 500);
  assert.equal(normalized.message, "Server configuration error");
  assert.equal(normalized.exposeMessage, false);
});

test("errorResponse returns safe payload on 500/internal errors containing requestId", async () => {
  const request = new Request("http://localhost/api/test", {
    method: "POST"
  });
  const internalErr = new Error("Fatal system core error");
  const response = await errorResponse(request, internalErr);
  assert.equal(response.status, 500);

  const payload: any = await response.json();
  assert.equal(payload.success, false);
  assert.ok(payload.error);
  assert.equal(payload.error.code, "INTERNAL_SERVER_ERROR");
  assert.equal(payload.error.message, "Something went wrong. Please try again.");
  assert.ok(payload.error.requestId);
});

test("errorResponse extracts user ID from cookies and logs it with method, route, stack, and requestId", async () => {
  // Sign a valid test auth token
  const userId = "usr_test_999";
  const token = signAuthToken(
    createAuthTokenPayload({
      id: userId,
      email: "test-user@pacereach.com",
      currentPlanId: null,
      subscriptionStatus: null,
      subscriptionExpiresAt: null
    })
  );

  const request = new Request("http://localhost/api/secure-action", {
    method: "DELETE",
    headers: {
      cookie: `pacereach_session_v2=${token}`
    }
  });

  const testError = new Error("Simulated database failure");
  
  // Spy on console.error to intercept structured logger output
  const originalConsoleError = console.error;
  let interceptedLog: any = null;

  console.error = (msg: any) => {
    try {
      const parsed = JSON.parse(msg);
      if (parsed?.message === "api.request_failed") {
        interceptedLog = parsed;
      }
    } catch {
      if (typeof msg === "object" && msg?.message === "api.request_failed") {
        interceptedLog = msg;
      }
    }
  };

  try {
    await errorResponse(request, testError);
  } finally {
    console.error = originalConsoleError;
  }

  assert.ok(interceptedLog, "Log should have been intercepted");
  assert.equal(interceptedLog.message, "api.request_failed");
  assert.equal(interceptedLog.route, "/api/secure-action");
  assert.equal(interceptedLog.method, "DELETE");
  assert.equal(interceptedLog.userId, userId);
  assert.ok(interceptedLog.requestId);
  assert.ok(interceptedLog.stack);
  assert.equal(interceptedLog.rawError, "Simulated database failure");
});

test("withApiErrorHandling normalizes legacy 500 responses without exposing raw messages", async () => {
  const handler = withApiErrorHandling(async function GET() {
    return NextResponse.json({ error: "raw SQL failure with internal details" }, { status: 500 });
  });

  const response = await handler(new Request("http://localhost/api/campaigns/launch"));
  assert.equal(response.status, 500);

  const payload: any = await response.json();
  assert.equal(payload.success, false);
  assert.equal(payload.error.code, "INTERNAL_SERVER_ERROR");
  assert.equal(payload.error.category, "system");
  assert.equal(payload.error.severity, "critical");
  assert.equal(payload.error.message, "Something went wrong. Please try again.");
  assert.ok(payload.error.requestId);
});
