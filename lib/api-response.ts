import { NextResponse } from "next/server";
import { buildSecurityHeaders } from "@/lib/security";
import { getRequestContext } from "@/lib/request-context";

type JsonHeaders = Record<string, string>;

export type ApiSuccess<T> = {
  success: true;
  data: T;
};

export type ApiFailure = {
  success: false;
  error: {
    code: string;
    category?: string;
    severity?: string;
    message: string;
    requestId?: string;
  } & Record<string, unknown>;
};

function mergeHeaders(request: Request | undefined, headers?: JsonHeaders) {
  return {
    ...(request ? buildSecurityHeaders(request) : { "Cache-Control": "no-store" }),
    ...(headers ?? {})
  };
}

export function ok<T>(data: T, init?: { status?: number; headers?: JsonHeaders; request?: Request }) {
  return NextResponse.json<ApiSuccess<T>>(
    {
      success: true,
      data
    },
    {
      status: init?.status ?? 200,
      headers: mergeHeaders(init?.request, init?.headers)
    }
  );
}

export function fail(
  code: string,
  message: string,
  init?: { status?: number; headers?: JsonHeaders; details?: Record<string, unknown>; request?: Request; retryable?: boolean }
) {
  const status = init?.status ?? 400;
  const isInternal = status === 500 || code === "INTERNAL_ERROR" || code === "INTERNAL_SERVER_ERROR";
  const category = code.startsWith("DATABASE_")
    ? "database"
    : status === 429
      ? "rate_limit"
      : status >= 500
        ? "system"
        : "validation";
  const severity = status >= 500 ? "critical" : "warning";
  const safeCode = isInternal ? "INTERNAL_SERVER_ERROR" : code;
  const safeMessage = isInternal
    ? "Something went wrong. Please try again."
    : message;

  const requestId = init?.request ? getRequestContext(init.request).requestId : crypto.randomUUID();

  const payload: Record<string, any> = {
    success: false,
    error: {
      code: safeCode,
      category,
      severity,
      message: safeMessage,
      retryable: Boolean(init?.retryable),
      requestId
    }
  };

  if (process.env.NODE_ENV !== "production") {
    payload.error.status = status;
    if (typeof init?.retryable === "boolean") {
      payload.error.retryable = init.retryable;
    }
    if (init?.details) {
      payload.error.details = init.details;
    }
  }

  return NextResponse.json<ApiFailure>(
    payload as ApiFailure,
    {
      status,
      headers: mergeHeaders(init?.request, init?.headers)
    }
  );
}
