import { fail } from "@/lib/api-response";
import { getCorrelationId, getRequestId, getTraceId } from "@/lib/request-context";
import { NextResponse } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function stripDefaultPort(origin: string) {
  return origin.replace(/:80$|:443$/, "");
}

function getAlternateWwwOrigins(origin: string) {
  try {
    const url = new URL(origin);
    const host = url.hostname;
    const candidates = new Set<string>();

    if (host.startsWith("www.")) {
      const alternate = new URL(origin);
      alternate.hostname = host.slice(4);
      candidates.add(stripDefaultPort(alternate.origin));
    } else if (host.split(".").length >= 2) {
      const alternate = new URL(origin);
      alternate.hostname = `www.${host}`;
      candidates.add(stripDefaultPort(alternate.origin));
    }

    return candidates;
  } catch {
    return new Set<string>();
  }
}

function getAllowedOrigins(request: Request) {
  const allowedOrigins = new Set<string>();
  const requestOrigin = stripDefaultPort(new URL(request.url).origin);

  allowedOrigins.add(requestOrigin);
  for (const candidate of getAlternateWwwOrigins(requestOrigin)) {
    allowedOrigins.add(candidate);
  }

  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const configuredOrigin = stripDefaultPort(new URL(configuredAppUrl).origin);
      allowedOrigins.add(configuredOrigin);
      for (const candidate of getAlternateWwwOrigins(configuredOrigin)) {
        allowedOrigins.add(candidate);
      }
    } catch {
      // Ignore malformed APP_URL here. Full env validation happens in the release gate.
    }
  }

  return allowedOrigins;
}

export function validateCsrfRequest(request: Request) {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return { ok: true as const };
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
    return { ok: false as const, reason: "Cross-site request blocked" };
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return { ok: false as const, reason: "Missing Origin header" };
  }

  if (!getAllowedOrigins(request).has(stripDefaultPort(origin))) {
    return { ok: false as const, reason: "Cross-site request blocked" };
  }

  return { ok: true as const };
}

export function enforceCsrfProtection(
  request: Request,
  options?: { responseType?: "fail" | "legacy" }
) {
  const csrf = validateCsrfRequest(request);
  if (csrf.ok) {
    return null;
  }

  if (options?.responseType === "fail") {
    return fail("CSRF_REJECTED", csrf.reason, {
      status: 403,
      request,
      headers: buildSecurityHeaders(request)
    });
  }

  return NextResponse.json(
    { error: csrf.reason },
    {
      status: 403,
      headers: buildSecurityHeaders(request)
    }
  );
}

export function buildSecurityHeaders(request: Request) {
  return {
    "x-request-id": getRequestId(request),
    "x-trace-id": getTraceId(request),
    "x-correlation-id": getCorrelationId(request),
    "Cache-Control": "no-store"
  };
}

export function timingSafeStringEqual(actual: unknown, expected: unknown): boolean {
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  if (expected.length === 0) return false;
  
  try {
    // Use dynamic require to avoid loading Node.js native crypto in Next.js Edge Runtime (middleware)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crypto = require("crypto");
    const actualDigest = crypto.createHash("sha256").update(actual, "utf8").digest();
    const expectedDigest = crypto.createHash("sha256").update(expected, "utf8").digest();
    return crypto.timingSafeEqual(actualDigest, expectedDigest);
  } catch {
    // Safe fallback for Edge Runtime if ever invoked there
    if (actual.length !== expected.length) return false;
    let result = 0;
    for (let i = 0; i < actual.length; i++) {
      result |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return result === 0;
  }
}
