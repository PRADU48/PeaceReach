import { logger } from "@/lib/logger";

type PerfKind = "api" | "db" | "auth";

type BasePerfEvent = {
  kind: PerfKind;
  at: string;
  durationMs: number;
  requestId?: string | null;
};

type ApiPerfEvent = BasePerfEvent & {
  kind: "api";
  route: string;
  method: string;
  status: number;
};

type DbPerfEvent = BasePerfEvent & {
  kind: "db";
  operation: string;
  attempts: number;
  success: boolean;
  host?: string;
  port?: string;
  retryPolicy?: {
    attempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
  };
};

type AuthPerfEvent = BasePerfEvent & {
  kind: "auth";
  operation: "getCurrentUser";
  success: boolean;
};

export type PerfEvent = ApiPerfEvent | DbPerfEvent | AuthPerfEvent;

const MAX_PERF_EVENTS = Number(process.env.PERF_EVENTS_MAX ?? 1000);

const perfState = globalThis as typeof globalThis & {
  __pacereachPerfEvents?: PerfEvent[];
};

function getStore() {
  if (!perfState.__pacereachPerfEvents) {
    perfState.__pacereachPerfEvents = [];
  }
  return perfState.__pacereachPerfEvents;
}

export function recordPerfEvent(event: PerfEvent) {
  const store = getStore();
  store.push(event);
  if (store.length > MAX_PERF_EVENTS) {
    store.splice(0, store.length - MAX_PERF_EVENTS);
  }

  if (event.durationMs >= 1200) {
    logger.warn("perf.slow_operation", event);
  }
}

function percent(values: number[], p: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx] ?? 0;
}

export function getPerfReport() {
  const events = getStore();
  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  const recent = events.filter((event) => new Date(event.at).getTime() >= oneHourAgo);

  const apiEvents = recent.filter((event): event is ApiPerfEvent => event.kind === "api");
  const dbEvents = recent.filter((event): event is DbPerfEvent => event.kind === "db");
  const authEvents = recent.filter((event): event is AuthPerfEvent => event.kind === "auth");

  const apiByRoute = new Map<string, ApiPerfEvent[]>();
  for (const event of apiEvents) {
    const key = `${event.method} ${event.route}`;
    const bucket = apiByRoute.get(key) ?? [];
    bucket.push(event);
    apiByRoute.set(key, bucket);
  }

  const apiSummary = Array.from(apiByRoute.entries())
    .map(([route, bucket]) => {
      const durations = bucket.map((item) => item.durationMs);
      const errorCount = bucket.filter((item) => item.status >= 500).length;
      return {
        route,
        count: bucket.length,
        p50Ms: Number(percent(durations, 50).toFixed(1)),
        p95Ms: Number(percent(durations, 95).toFixed(1)),
        avgMs: Number((durations.reduce((sum, value) => sum + value, 0) / Math.max(1, durations.length)).toFixed(1)),
        errorRate: Number((errorCount / Math.max(1, bucket.length)).toFixed(4))
      };
    })
    .sort((a, b) => b.p95Ms - a.p95Ms)
    .slice(0, 30);

  const dbDurations = dbEvents.map((item) => item.durationMs);
  const authDurations = authEvents.map((item) => item.durationMs);

  return {
    window: "last_60_minutes",
    sampleSize: recent.length,
    counts: {
      api: apiEvents.length,
      db: dbEvents.length,
      auth: authEvents.length
    },
    apiSummary,
    dbSummary: {
      count: dbEvents.length,
      p50Ms: Number(percent(dbDurations, 50).toFixed(1)),
      p95Ms: Number(percent(dbDurations, 95).toFixed(1)),
      avgMs: Number((dbDurations.reduce((sum, value) => sum + value, 0) / Math.max(1, dbDurations.length)).toFixed(1)),
      failureCount: dbEvents.filter((item) => !item.success).length
    },
    authSummary: {
      count: authEvents.length,
      p50Ms: Number(percent(authDurations, 50).toFixed(1)),
      p95Ms: Number(percent(authDurations, 95).toFixed(1)),
      avgMs: Number((authDurations.reduce((sum, value) => sum + value, 0) / Math.max(1, authDurations.length)).toFixed(1)),
      failureCount: authEvents.filter((item) => !item.success).length
    },
    recentSlowEvents: recent
      .filter((event) => event.durationMs >= 1200)
      .slice(-100)
      .reverse()
  };
}
