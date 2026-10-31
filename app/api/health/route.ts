import { withApiErrorHandling } from "@/lib/error-core";
import { NextResponse } from "next/server";
import { getDatabaseRuntimeStatus } from "@/lib/db";
import { getDatabaseHealth } from "@/lib/persistence";

export const dynamic = "force-dynamic";

const GETHandler = async function GET() {
  const dbStatus = getDatabaseRuntimeStatus();
  const dbHealth = await getDatabaseHealth();
  const querySuccess = dbHealth.ok;
  const isHealthy = dbStatus.healthy && querySuccess;

  const payload = {
    status: isHealthy ? "healthy" : "unhealthy",
    timestamp: new Date().toISOString(),
    components: {
      database: {
        status: isHealthy ? "up" : "down",
        latencyMs: dbHealth.latencyMs,
        circuitBreaker: {
          open: dbStatus.circuitOpen,
          openUntil: dbStatus.circuitOpenUntil,
          consecutiveFailures: dbStatus.consecutiveFailures,
          lastErrorClass: dbStatus.lastErrorClass,
        }
      }
    }
  };

  return NextResponse.json(payload, {
    status: isHealthy ? 200 : 503,
    headers: {
      "Cache-Control": "no-store, max-age=0",
    }
  });
}

export const GET = withApiErrorHandling(GETHandler);
