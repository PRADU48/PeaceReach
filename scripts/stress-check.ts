const DEFAULT_CONCURRENCY = 5;
const DEFAULT_REQUESTS = 25;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_ME_EXPECTED_STATUS = 401;

type EndpointResult = {
  path: string;
  status: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
};

function parseNumber(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

function percentile(values: number[], p: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

async function requestWithTiming(baseUrl: string, path: string, timeoutMs: number): Promise<EndpointResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "Accept": "application/json"
      }
    });

    const latencyMs = Date.now() - started;
    return {
      path,
      status: res.status,
      latencyMs,
      ok: res.ok
    };
  } catch (error) {
    const latencyMs = Date.now() - started;
    return {
      path,
      status: 0,
      latencyMs,
      ok: false,
      error: error instanceof Error ? error.message : "request_failed"
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function probeEndpoint(baseUrl: string, path: string, timeoutMs: number) {
  const result = await requestWithTiming(baseUrl, path, timeoutMs);
  return result.status > 0;
}

async function runStress(baseUrl: string, paths: string[], totalRequests: number, concurrency: number, timeoutMs: number) {
  const results: EndpointResult[] = [];
  let index = 0;

  async function worker() {
    while (index < totalRequests) {
      const current = index;
      index += 1;
      const path = paths[current % paths.length] ?? paths[0]!;
      const result = await requestWithTiming(baseUrl, path, timeoutMs);
      results.push(result);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function main() {
  const baseUrl = process.env.STRESS_BASE_URL?.trim();
  if (!baseUrl) {
    console.error("STRESS_BASE_URL is required (example: https://your-staging-host)");
    process.exit(1);
  }

  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl);
  } catch {
    console.error("STRESS_BASE_URL must be a valid absolute URL");
    process.exit(1);
    return;
  }

  if (!["http:", "https:"].includes(parsedBase.protocol)) {
    console.error("STRESS_BASE_URL must use http or https");
    process.exit(1);
  }

  const concurrency = parseNumber(process.env.STRESS_CONCURRENCY, DEFAULT_CONCURRENCY);
  const totalRequests = parseNumber(process.env.STRESS_REQUESTS, DEFAULT_REQUESTS);
  const timeoutMs = parseNumber(process.env.STRESS_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);

  const candidateHealthPaths = ["/api/health", "/api/health/live", "/api/health/ready"];
  const availableHealthPaths: string[] = [];
  for (const path of candidateHealthPaths) {
    if (await probeEndpoint(baseUrl, path, timeoutMs)) {
      availableHealthPaths.push(path);
    }
  }

  if (availableHealthPaths.length === 0) {
    console.error("No health endpoint responded successfully.");
    process.exit(1);
  }

  const meCheck = await requestWithTiming(baseUrl, "/api/me", timeoutMs);
  if (meCheck.status !== DEFAULT_ME_EXPECTED_STATUS) {
    console.error(`/api/me expected ${DEFAULT_ME_EXPECTED_STATUS} unauthenticated, got ${meCheck.status}`);
    process.exit(1);
  }

  const results = await runStress(baseUrl, availableHealthPaths, totalRequests, concurrency, timeoutMs);

  const latencies = results.map((r) => r.latencyMs);
  const successes = results.filter((r) => r.ok).length;
  const failures = results.length - successes;
  const failureRate = results.length > 0 ? failures / results.length : 1;
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);

  const maxFailureRate = 0.1;
  const maxP95Ms = 4000;

  console.log("Stress summary");
  console.log(`- base_url: ${baseUrl}`);
  console.log(`- total_requests: ${results.length}`);
  console.log(`- success_count: ${successes}`);
  console.log(`- failure_count: ${failures}`);
  console.log(`- p50_ms: ${p50}`);
  console.log(`- p95_ms: ${p95}`);
  console.log(`- endpoints: ${availableHealthPaths.join(", ")}`);

  if (failureRate > maxFailureRate) {
    console.error(`Failure rate ${Math.round(failureRate * 100)}% exceeded threshold ${Math.round(maxFailureRate * 100)}%`);
    process.exit(1);
  }

  if (p95 > maxP95Ms) {
    console.error(`p95 latency ${p95}ms exceeded threshold ${maxP95Ms}ms`);
    process.exit(1);
  }
}

void main();
