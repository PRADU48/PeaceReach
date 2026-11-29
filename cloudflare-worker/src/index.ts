/**
 * PaceReach Dispatch Worker
 */

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_DB_URL: string;

  DISPATCH_WORKER_SECRET: string;
  INTERNAL_WORKER_SECRET: string;
  ENCRYPTION_KEY: string;
  TOKEN_SIGNING_SECRET: string;
  RESEND_WEBHOOK_SECRET?: string;

  BATCH_SIZE: string;
  MAX_RUNTIME_MS: string;
  ENVIRONMENT: string;
  APP_URL: string;
}

interface _LegacyEmailJob {
  id: string;
  workspace_id: string;
  campaign_id: string;
  contact_id: string;
  email_account_id: string;
  campaign_step_id: string;
  attempt_count: number;
  max_attempts?: number;
}

type WorkerErrorSeverity = "warning" | "error" | "critical";
type WorkerErrorCategory = "auth" | "database" | "upstream" | "email" | "queue" | "system";

type WorkerAppError = {
  code: string;
  category: WorkerErrorCategory;
  severity: WorkerErrorSeverity;
  status: number;
  message: string;
  retryable: boolean;
};

type SignedTokenPayload = {
  action: "click" | "unsubscribe";
  exp: number;
  nonce: string;
  eventId?: string;
  url?: string;
  workspaceId?: string;
  email?: string;
  campaignId?: string;
};

const TRACKING_PIXEL = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00,
  0x01, 0x00, 0x80, 0x00, 0x00, 0xff, 0xff, 0xff,
  0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x01, 0x00,
  0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44,
  0x01, 0x00, 0x3b
]);

const _TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;
const PRIVATE_HOST_PATTERN =
  /(^localhost$)|(^127\.)|(^0\.0\.0\.0$)|(^10\.)|(^192\.168\.)|(^169\.254\.)|(^172\.(1[6-9]|2\d|3[01])\.)|(^::1$)/i;

function isProductionEnv(env: Env) {
  return env.ENVIRONMENT?.toLowerCase() === "production";
}

function getAppUrl(env: Env): string {
  return (env.APP_URL || "").trim().replace(/\/+$/, "");
}

function makeRequestId() {
  return crypto.randomUUID();
}

function normalizeWorkerError(error: unknown): WorkerAppError {
  const message = error instanceof Error ? error.message : String(error);
  if (/Unauthorized|forbidden|token/i.test(message)) {
    return { code: "UNAUTHORIZED", category: "auth", severity: "warning", status: 401, message: "Unauthorized", retryable: false };
  }
  if (/Supabase|database|query|rpc|insert|update/i.test(message)) {
    return { code: "DATABASE_ERROR", category: "database", severity: "critical", status: 503, message: "Database temporarily unavailable", retryable: true };
  }
  if (/Resend API failed|SMTP dispatch API failed|missing resend key|incomplete smtp/i.test(message)) {
    return { code: "EMAIL_DELIVERY_FAILED", category: "email", severity: "error", status: 502, message: "Email delivery failed", retryable: true };
  }
  if (/timeout|network|fetch/i.test(message)) {
    return { code: "UPSTREAM_UNAVAILABLE", category: "upstream", severity: "error", status: 502, message: "Upstream service unavailable", retryable: true };
  }
  return { code: "INTERNAL_ERROR", category: "system", severity: "critical", status: 500, message: "Unexpected internal error", retryable: false };
}

function workerErrorResponse(requestId: string, appError: WorkerAppError) {
  const isInternal = appError.status >= 500;
  return Response.json({
    success: false,
    error: {
      code: isInternal ? "INTERNAL_SERVER_ERROR" : appError.code,
      category: appError.category,
      severity: appError.severity,
      retryable: appError.retryable,
      message: isInternal ? "Something went wrong. Please try again." : appError.message,
      requestId
    }
  }, {
    status: appError.status,
    headers: {
      "x-request-id": requestId,
      "cache-control": "no-store"
    }
  });
}

async function insertWorkerErrorEvent(env: Env, input: {
  requestId: string;
  route: string;
  method: string;
  error: WorkerAppError;
  rawError: unknown;
}) {
  const raw = input.rawError instanceof Error ? input.rawError.message : String(input.rawError);
  const sanitizedRaw = raw
    .replace(/Bearer\s+[a-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/re_[a-zA-Z0-9]{24,48}/g, "[REDACTED_KEY]")
    .replace(/key-[a-zA-Z0-9]{16,}/g, "[REDACTED_KEY]");
  try {
    await supabaseInsert(env, "app_error_events", {
      id: crypto.randomUUID(),
      request_id: input.requestId,
      route: input.route,
      method: input.method,
      code: input.error.code,
      category: input.error.category,
      severity: input.error.severity,
      status: input.error.status,
      safe_message: input.error.message,
      retryable: input.error.retryable,
      details: JSON.stringify({ source: "cloudflare-worker" }),
      raw_error: sanitizedRaw,
      created_at: new Date().toISOString()
    });
  } catch {
    // best effort
  }
}

function assertWorkerEnv(env: Env) {
  if (!env.SUPABASE_URL?.trim()) throw new Error("SUPABASE_URL is required");
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  if (!env.INTERNAL_WORKER_SECRET?.trim()) throw new Error("INTERNAL_WORKER_SECRET is required");
  if (!env.TOKEN_SIGNING_SECRET?.trim()) throw new Error("TOKEN_SIGNING_SECRET is required");
  
  const appUrl = getAppUrl(env);
  if (!appUrl?.trim()) throw new Error("APP_URL is required");

  const parsed = new URL(appUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("APP_URL must be HTTP(S)");
  if (isProductionEnv(env) && PRIVATE_HOST_PATTERN.test(parsed.hostname)) {
    throw new Error("APP_URL cannot be localhost/private in production");
  }
}

function base64UrlEncode(input: string | Uint8Array) {
  const binary =
    typeof input === "string"
      ? input
      : Array.from(input)
          .map((byte) => String.fromCharCode(byte))
          .join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
  return atob(padded);
}

function toBytes(input: string) {
  return new TextEncoder().encode(input);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) mismatch |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return mismatch === 0;
}

async function hmacSign(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", toBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, toBytes(message));
  return new Uint8Array(signature);
}

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
}

function verifyBearerSecret(authHeader: string | null, expectedSecret: string | undefined) {
  const secret = (expectedSecret || "").trim();
  if (!secret || !authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  return timingSafeEqual(toBytes(token), toBytes(secret));
}

function isSafeRedirectUrl(url: string, baseUrl: string) {
  try {
    const parsed = new URL(url, baseUrl);
    if (!["http:", "https:"].includes(parsed.protocol)) return false;
    if (parsed.username || parsed.password) return false;
    if (PRIVATE_HOST_PATTERN.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function createSignedToken(env: Env, payload: SignedTokenPayload) {
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = await hmacSign(env.TOKEN_SIGNING_SECRET, encodedPayload);
  return `${encodedPayload}.${base64UrlEncode(signature)}`;
}

async function verifySignedToken(env: Env, token: string, expectedAction: "click" | "unsubscribe") {
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false as const, reason: "malformed" };
  const [encodedPayload, encodedSignature] = parts;
  if (!encodedPayload || !encodedSignature) return { ok: false as const, reason: "malformed" };

  let payload: SignedTokenPayload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload)) as SignedTokenPayload;
  } catch {
    return { ok: false as const, reason: "malformed" };
  }

  if (payload.action !== expectedAction) return { ok: false as const, reason: "wrong_action" };
  if (!payload.exp || Date.now() > payload.exp * 1000) return { ok: false as const, reason: "expired" };
  if (!payload.nonce || payload.nonce.length < 8) return { ok: false as const, reason: "invalid_nonce" };

  const computed = await hmacSign(env.TOKEN_SIGNING_SECRET, encodedPayload);
  const canonicalSignature = base64UrlEncode(computed);
  if (!timingSafeEqual(toBytes(canonicalSignature), toBytes(encodedSignature))) {
    return { ok: false as const, reason: "bad_signature" };
  }

  return { ok: true as const, payload };
}

async function fetchWithTimeout(url: string | URL | Request, options: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return response;
  } finally {
    clearTimeout(id);
  }
}

async function _supabaseRpc(env: Env, fnName: string, params: Record<string, unknown>) {
  const res = await fetchWithTimeout(`${env.SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: "return=representation"
    },
    body: JSON.stringify(params)
  });
  if (!res.ok) throw new Error(`Supabase RPC ${fnName} failed (${res.status})`);
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function supabaseQuery(env: Env, table: string, query = "") {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}${query ? `?${query}` : ""}`;
  const res = await fetchWithTimeout(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
    }
  });
  if (!res.ok) throw new Error(`Supabase query ${table} failed (${res.status})`);
  return res.json();
}

async function supabaseInsert(env: Env, table: string, data: Record<string, unknown>, prefer = "return=minimal") {
  const res = await fetchWithTimeout(`${env.SUPABASE_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: prefer
    },
    body: JSON.stringify(data)
  });
  if (!res.ok && res.status !== 409) throw new Error(`Supabase insert ${table} failed (${res.status})`);
}

async function supabaseUpdate(env: Env, table: string, id: string, data: Record<string, unknown>) {
  const res = await fetchWithTimeout(`${env.SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: "return=minimal"
    },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error(`Supabase update ${table}/${id} failed (${res.status})`);
}

async function handleTrackOpen(eventId: string, env: Env): Promise<Response> {
  if (isValidUuid(eventId)) {
    try {
      await supabaseInsert(env, "SystemEvent", {
        id: crypto.randomUUID(),
        eventType: "email.opened",
        userId: null,
        metadata: JSON.stringify({ eventId: eventId.trim(), tracked_at: new Date().toISOString() }),
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      await insertWorkerErrorEvent(env, {
        requestId: makeRequestId(),
        route: "/track/open",
        method: "GET",
        error: normalizeWorkerError(error),
        rawError: error
      });
    }
  }

  return new Response(TRACKING_PIXEL, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0"
    }
  });
}

async function handleTrackClick(token: string, env: Env): Promise<Response> {
  const verified = await verifySignedToken(env, token, "click");
  if (!verified.ok) return new Response("Invalid click token", { status: 400 });

  const { eventId, url } = verified.payload;
  if (!eventId || !isValidUuid(eventId) || !url || !isSafeRedirectUrl(url, getAppUrl(env))) {
    return new Response("Invalid click token", { status: 400 });
  }

  try {
    await supabaseInsert(env, "SystemEvent", {
      id: crypto.randomUUID(),
      eventType: "email.clicked",
      userId: null,
      metadata: JSON.stringify({ eventId: eventId.trim(), url, tracked_at: new Date().toISOString() }),
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    await insertWorkerErrorEvent(env, {
      requestId: makeRequestId(),
      route: "/track/click",
      method: "GET",
      error: normalizeWorkerError(error),
      rawError: error
    });
  }

  return Response.redirect(url, 302);
}

async function cancelCanonicalRecipientAndJobs(
  env: Env,
  userId: string,
  email: string,
  recipientStatus: "UNSUBSCRIBED" | "BOUNCED",
  jobError: string
) {
  const normalizedEmail = email.trim().toLowerCase();
  const campaigns = (await supabaseQuery(
    env,
    "Campaign",
    `userId=eq.${encodeURIComponent(userId)}&select=id`
  )) as Array<{ id: string }>;

  const campaignIds = (campaigns || []).map((c) => c.id).filter(Boolean);
  if (campaignIds.length === 0) {
    return;
  }

  const inFilter = campaignIds.map((id) => encodeURIComponent(id)).join(",");
  const recipients = (await supabaseQuery(
    env,
    "Recipient",
    `campaignId=in.(${inFilter})&email=ilike.${encodeURIComponent(normalizedEmail)}&select=id`
  )) as Array<{ id: string }>;

  const nowIso = new Date().toISOString();
  for (const recipient of recipients || []) {
    await supabaseUpdate(env, "Recipient", recipient.id, { status: recipientStatus });

    const jobsUrl = `${env.SUPABASE_URL}/rest/v1/EmailJob?recipientId=eq.${encodeURIComponent(recipient.id)}&status=eq.PENDING`;
    await fetchWithTimeout(jobsUrl, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        status: "CANCELED",
        error: jobError,
        updatedAt: nowIso
      })
    });
  }
}

async function handleUnsubscribe(token: string, request: Request, env: Env): Promise<Response> {
  if (request.method === "GET") {
    return new Response(
      "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Unsubscribe</title></head><body><form method=\"POST\"><button type=\"submit\">Confirm Unsubscribe</button></form></body></html>",
      { headers: { "Content-Type": "text/html;charset=UTF-8" } }
    );
  }

  const verified = await verifySignedToken(env, token, "unsubscribe");
  if (!verified.ok) {
    // Support canonical Next.js DB-backed UnsubscribeToken values via app API
    const appRes = await fetchWithTimeout(`${getAppUrl(env)}/api/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token })
    });
    if (!appRes.ok) {
      return new Response("Invalid unsubscribe token", { status: appRes.status === 410 ? 410 : 400 });
    }
    return new Response("<html><body><h1>✓ Unsubscribed</h1></body></html>", {
      headers: { "Content-Type": "text/html;charset=UTF-8" }
    });
  }

  const { workspaceId: userId, email, campaignId } = verified.payload;
  if (!userId || !email) {
    return new Response("Invalid unsubscribe token", { status: 400 });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();

  await supabaseInsert(
    env,
    "SuppressionEntry",
    {
      id: crypto.randomUUID(),
      userId,
      email: normalizedEmail,
      reason: "unsubscribe",
      source: "worker_unsubscribe_link",
      campaignId: campaignId || null,
      createdAt: nowIso
    },
    "resolution=ignore-duplicates,return=minimal"
  );

  await cancelCanonicalRecipientAndJobs(
    env,
    userId,
    normalizedEmail,
    "UNSUBSCRIBED",
    "Cancelled: Contact unsubscribed"
  );

  return new Response("<html><body><h1>✓ Unsubscribed</h1></body></html>", {
    headers: { "Content-Type": "text/html;charset=UTF-8" }
  });
}

function verifyResendWebhook(request: Request, env: Env) {
  return verifyBearerSecret(request.headers.get("authorization"), env.RESEND_WEBHOOK_SECRET);
}

async function handleWebhook(provider: string, request: Request, env: Env): Promise<Response> {
  const requestId = request.headers.get("x-request-id") || makeRequestId();
  if (provider !== "resend") {
    return workerErrorResponse(requestId, { code: "UPSTREAM_UNAVAILABLE", category: "upstream", severity: "warning", status: 501, message: "Webhook provider not implemented", retryable: false });
  }

  if (!verifyResendWebhook(request, env)) {
    return workerErrorResponse(requestId, { code: "UNAUTHORIZED", category: "auth", severity: "warning", status: 401, message: "Unauthorized", retryable: false });
  }

  const body = await request.json().catch(() => null) as any;
  if (!body) return workerErrorResponse(requestId, { code: "VALIDATION_ERROR", category: "system", severity: "warning", status: 400, message: "Invalid payload", retryable: false });

  const eventType = String(body.type || body.event || "").toLowerCase();
  const providerEventId = String(body.id || body.event_id || "");
  const recipient = String(body.data?.to?.[0] || body.email || "").trim().toLowerCase();
  const providerMessageId = String(body.data?.email_id || body.data?.message_id || body.message_id || "");

  if (!eventType || !providerEventId || !providerMessageId) {
    return workerErrorResponse(requestId, { code: "VALIDATION_ERROR", category: "system", severity: "warning", status: 400, message: "Invalid payload", retryable: false });
  }

  const existing = (await supabaseQuery(
    env,
    "SystemEvent",
    `eventType=eq.webhook_${encodeURIComponent(providerEventId)}&select=id&limit=1`
  )) as any[];

  if (existing.length > 0) {
    return Response.json({ received: true, duplicate: true });
  }

  const logs = (await supabaseQuery(
    env,
    "EmailLog",
    `providerId=eq.${encodeURIComponent(providerMessageId)}&select=id,userId,campaignId,recipientId,toEmail&limit=1`
  )) as Array<{ id: string; userId: string; campaignId: string; recipientId: string | null; toEmail: string }>;

  if (!logs[0]) {
    return workerErrorResponse(requestId, { code: "NOT_FOUND", category: "database", severity: "warning", status: 404, message: "Associated email log not found", retryable: false });
  }

  const log = logs[0];
  const nowIso = new Date().toISOString();
  const targetEmail = recipient || log.toEmail.trim().toLowerCase();

  await supabaseInsert(
    env,
    "SystemEvent",
    {
      id: crypto.randomUUID(),
      eventType: `webhook_${providerEventId}`,
      userId: log.userId,
      metadata: JSON.stringify({ provider: "resend", eventType, providerMessageId, logId: log.id }),
      createdAt: nowIso
    },
    "resolution=ignore-duplicates,return=minimal"
  );

  const isBounce = eventType.includes("bounce") || eventType.includes("failed");
  const isComplaint = eventType.includes("complaint") || eventType.includes("spam");
  const isUnsubscribe = eventType.includes("unsubscribe");
  const shouldSuppress = isBounce || isComplaint || isUnsubscribe;

  if (shouldSuppress) {
    await supabaseUpdate(env, "EmailLog", log.id, {
      deliveryStatus: isComplaint ? "complained" : "bounced",
      bounceType: isBounce ? "hard" : null,
      deliveryReason: eventType,
      updatedAt: nowIso
    });

    if (targetEmail) {
      await supabaseInsert(
        env,
        "SuppressionEntry",
        {
          id: crypto.randomUUID(),
          userId: log.userId,
          email: targetEmail,
          reason: isUnsubscribe ? "unsubscribe" : isComplaint ? "complaint" : "hard_bounce",
          source: "webhook",
          campaignId: log.campaignId || null,
          createdAt: nowIso
        },
        "resolution=ignore-duplicates,return=minimal"
      );

      await cancelCanonicalRecipientAndJobs(
        env,
        log.userId,
        targetEmail,
        isUnsubscribe ? "UNSUBSCRIBED" : "BOUNCED",
        `Cancelled: Recipient ${isUnsubscribe ? "unsubscribed" : "bounced"}`
      );
    }
  } else if (eventType.includes("deliver")) {
    await supabaseUpdate(env, "EmailLog", log.id, {
      deliveryStatus: "delivered",
      updatedAt: nowIso
    });
  }

  return Response.json({ received: true });
}

const workerDefaultExport = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = request.headers.get("x-request-id") || makeRequestId();
    try {
      assertWorkerEnv(env);
    } catch (error) {
      const appError = normalizeWorkerError(error);
      await insertWorkerErrorEvent(env, {
        requestId,
        route: "/",
        method: request.method,
        error: appError,
        rawError: error
      });
      return workerErrorResponse(requestId, appError);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/dispatch" && request.method === "POST") {
      return workerErrorResponse(requestId, {
        code: "ROUTE_RETIRED",
        category: "system",
        severity: "warning",
        status: 410,
        message: "Legacy /dispatch endpoint is retired. Scheduled worker dispatches via /api/internal/worker.",
        retryable: false
      });
    }

    if (path.startsWith("/track/open/") && request.method === "GET") {
      const eventId = path.split("/track/open/")[1];
      if (eventId) return handleTrackOpen(eventId, env);
    }

    if (path.startsWith("/track/click/") && request.method === "GET") {
      const token = path.split("/track/click/")[1];
      if (token) return handleTrackClick(token, env);
    }

    if (path.startsWith("/unsubscribe/")) {
      const token = path.split("/unsubscribe/")[1];
      if (token) return handleUnsubscribe(token, request, env);
    }

    if (path.startsWith("/webhooks/email/") && request.method === "POST") {
      const provider = path.split("/webhooks/email/")[1];
      if (provider) return handleWebhook(provider, request, env);
    }

    if (path === "/" || path === "/health") {
      return Response.json({ status: "ok", worker: "pacereach-dispatch-worker", timestamp: new Date().toISOString() });
    }

    return workerErrorResponse(requestId, { code: "NOT_FOUND", category: "system", severity: "warning", status: 404, message: "Not Found", retryable: false });
  },

  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    try {
      assertWorkerEnv(env);
      
      const targetUrl = new URL("/api/internal/worker", getAppUrl(env)).toString();
      
      const triggerTask = fetch(targetUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.INTERNAL_WORKER_SECRET}`,
          "Content-Type": "application/json",
          "x-request-id": crypto.randomUUID()
        }
      }).then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.error(`[cron] Next.js worker failed (${res.status}): ${text.substring(0, 200)}`);
        } else {
          const data = await res.json().catch(() => ({}));
          console.log(`[cron] Next.js worker success:`, JSON.stringify(data));
        }
      }).catch((err) => {
        console.error("[cron] fetch to Next.js worker failed", err instanceof Error ? err.message : String(err));
      });

      ctx.waitUntil(triggerTask);
    } catch (error) {
      console.error("[cron] dispatch error", error instanceof Error ? error.message : String(error));
    }
  }
};

export const __test__ = {
  createSignedToken,
  verifySignedToken,
  isSafeRedirectUrl,
  isValidUuid,
  verifyBearerSecret,
  verifyResendWebhook
};

export default workerDefaultExport;
