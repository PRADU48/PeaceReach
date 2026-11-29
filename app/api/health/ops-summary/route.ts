import { NextResponse } from "next/server";
import { countActiveBetaSeats, BETA_MAX_ACTIVE_USERS } from "@/lib/beta-access";
import { getDatabaseHealth } from "@/lib/persistence";
import { getWebhookBacklogCount, getEmailBacklogCount, getRegistrationMode } from "@/lib/system-config";
import { buildSecurityHeaders } from "@/lib/security";
import { withApiErrorHandling } from "@/lib/error-core";
import { isValidCronRequest } from "@/lib/cron-auth";
import { requireAdminApiUser } from "@/lib/admin-access";
import { enforceRouteRateLimit } from "@/lib/request-guards";
import { fail } from "@/lib/api-response";

const OPS_SUMMARY_CACHE_TTL_MS = 5_000;
let opsSummaryCache: {
  expiresAt: number;
  data: {
    betaActiveSeats: number;
    webhookBacklog: number;
    emailBacklog: number;
    registrationMode: Awaited<ReturnType<typeof getRegistrationMode>>;
  };
} | null = null;
let opsSummaryInFlight: Promise<{
  betaActiveSeats: number;
  webhookBacklog: number;
  emailBacklog: number;
  registrationMode: Awaited<ReturnType<typeof getRegistrationMode>>;
}> | null = null;

async function getCachedOpsSummaryData() {
  const now = Date.now();
  if (opsSummaryCache && opsSummaryCache.expiresAt > now) {
    return opsSummaryCache.data;
  }

  if (opsSummaryInFlight) {
    return opsSummaryInFlight;
  }

  const refreshPromise = (async () => {
    const [betaActiveSeats, webhookBacklog, emailBacklog, registrationMode] = await Promise.all([
      countActiveBetaSeats(),
      getWebhookBacklogCount(),
      getEmailBacklogCount(),
      getRegistrationMode()
    ]);
    const data = { betaActiveSeats, webhookBacklog, emailBacklog, registrationMode };
    opsSummaryCache = {
      expiresAt: Date.now() + OPS_SUMMARY_CACHE_TTL_MS,
      data
    };
    return data;
  })();

  opsSummaryInFlight = refreshPromise;
  try {
    return await refreshPromise;
  } finally {
    if (opsSummaryInFlight === refreshPromise) {
      opsSummaryInFlight = null;
    }
  }
}

const GETHandler = async function GET(request: Request) {
  const rateLimitedResponse = await enforceRouteRateLimit({
    request,
    key: "health-ops-summary",
    limit: 30,
    windowMs: 60 * 1000,
    message: "Too many ops-summary requests. Try again later."
  });
  if (rateLimitedResponse) {
    return rateLimitedResponse;
  }

  if (!isValidCronRequest(request)) {
    const adminAccess = await requireAdminApiUser();
    if (!adminAccess.ok) {
      return fail("UNAUTHORIZED", "Unauthorized", {
        status: 401,
        headers: buildSecurityHeaders(request)
      });
    }
  }

  const [dbHealth, summary] = await Promise.all([getDatabaseHealth(), getCachedOpsSummaryData()]);

  const payload = {
    status: dbHealth.ok ? "ok" : "degraded",
    beta: {
      activeSeats: summary.betaActiveSeats,
      maxSeats: BETA_MAX_ACTIVE_USERS,
      remainingSeats: Math.max(0, BETA_MAX_ACTIVE_USERS - summary.betaActiveSeats),
      registrationMode: summary.registrationMode
    },
    queues: {
      webhookBacklog: summary.webhookBacklog,
      emailBacklog: summary.emailBacklog
    },
    database: dbHealth
  };

  const status = dbHealth.ok ? 200 : 503;
  return NextResponse.json(payload, { status, headers: buildSecurityHeaders(request) });
};

export const GET = withApiErrorHandling(GETHandler);
