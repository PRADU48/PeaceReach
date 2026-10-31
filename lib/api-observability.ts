import { captureException, recordMetric } from "@/lib/telemetry";

export async function recordApiRouteMetric(input: {
  request: Request;
  route: string;
  startedAt: number;
  status: number;
  error?: unknown;
}) {
  await recordMetric({
    category: "api",
    name: "request.latency",
    metricType: "histogram",
    value: Date.now() - input.startedAt,
    unit: "ms",
    tags: {
      route: input.route,
      method: input.request.method,
      status: input.status
    },
    request: input.request
  });

  await recordMetric({
    category: "api",
    name: input.status >= 500 ? "request.error" : "request.count",
    tags: {
      route: input.route,
      method: input.request.method,
      status: input.status
    },
    request: input.request
  });

  if (input.error) {
    await captureException(input.error, {
      route: input.route,
      method: input.request.method,
      status: input.status
    });
  }
}
