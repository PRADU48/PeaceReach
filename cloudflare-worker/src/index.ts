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

interface EmailJob {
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

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;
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

function createNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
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

async function supabaseRpc(env: Env, fnName: string, params: Record<string, unknown>) {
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

function personalizeTemplate(template: string, contact: Record<string, any>): string {
  return template
    .replace(/\{\{first_name\}\}/gi, contact.first_name || "")
    .replace(/\{\{last_name\}\}/gi, contact.last_name || "")
    .replace(/\{\{email\}\}/gi, contact.email || "")
    .replace(/\{\{company\}\}/gi, contact.company || "")
    .replace(/\{\{name\}\}/gi, `${contact.first_name || ""} ${contact.last_name || ""}`.trim());
}

async function rewriteLinksForClickTracking(html: string, eventId: string, baseUrl: string, env: Env) {
  let rewritten = html;
  for (const match of html.matchAll(/href="([^"]+)"/gi)) {
    const whole = match[0];
    const url = match[1];
    if (!url || url.startsWith("mailto:") || url.startsWith("#") || url.includes("/unsubscribe/")) continue;
    if (!isSafeRedirectUrl(url, baseUrl)) continue;

    const clickToken = await createSignedToken(env, {
      action: "click",
      exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
      nonce: createNonce(),
      eventId,
      url
    });

    rewritten = rewritten.replace(whole, `href="${baseUrl}/track/click/${clickToken}"`);
  }
  return rewritten;
}

async function processJobs(env: Env, jobs: EmailJob[], requestOrigin: string) {
  const workerId = `cf-worker-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (!jobs || jobs.length === 0) return { dispatched: 0, sent: 0, failed: 0, workerId };

  let sent = 0;
  let failed = 0;

  // Per-batch caches to eliminate redundant REST round trips for shared workspace/account/step rows.
  const betaCache = new Map<string, any>();
  const emailAccountCache = new Map<string, any>();
  const providerAccountCache = new Map<string, any>();
  const stepCache = new Map<string, any>();

  for (const job of jobs) {
    let planType = "lite";
    let creds: any = null;
    try {
      const [betaRecord, emailAccount, contact, step] = await Promise.all([
        (async () => {
          if (betaCache.has(job.workspace_id)) return betaCache.get(job.workspace_id);
          const rows = (await supabaseQuery(
            env,
            "beta_access",
            `workspace_id=eq.${job.workspace_id}&status=eq.accepted&select=plan_type,expires_at,source,revoked_at&limit=1`
          )) as any[];
          const rec = rows?.[0] ?? null;
          betaCache.set(job.workspace_id, rec);
          return rec;
        })(),
        (async () => {
          if (emailAccountCache.has(job.email_account_id)) return emailAccountCache.get(job.email_account_id);
          const rows = (await supabaseQuery(
            env,
            "email_accounts",
            `id=eq.${job.email_account_id}&select=id,email,provider_account_id&limit=1`
          )) as any[];
          const rec = rows?.[0] ?? null;
          emailAccountCache.set(job.email_account_id, rec);
          return rec;
        })(),
        (async () => {
          const rows = (await supabaseQuery(
            env,
            "contacts",
            `id=eq.${job.contact_id}&select=id,email,first_name,last_name,company&limit=1`
          )) as any[];
          return rows?.[0] ?? null;
        })(),
        (async () => {
          if (stepCache.has(job.campaign_step_id)) return stepCache.get(job.campaign_step_id);
          const rows = (await supabaseQuery(
            env,
            "campaign_steps",
            `id=eq.${job.campaign_step_id}&select=id,subject,body&limit=1`
          )) as any[];
          const rec = rows?.[0] ?? null;
          stepCache.set(job.campaign_step_id, rec);
          return rec;
        })()
      ]);

      planType = betaRecord?.plan_type || "lite";
      if (betaRecord) {
        if (betaRecord.revoked_at) {
          throw new Error("Free Beta access revoked");
        }
        if (betaRecord.source === "free_beta_6_months") {
          const expiresAt = betaRecord.expires_at ? new Date(betaRecord.expires_at) : null;
          if (expiresAt && expiresAt <= new Date()) {
            throw new Error("Free Beta access expired");
          }
        }
      }

      if (!emailAccount) throw new Error("email account not found");

      let providerAccount = providerAccountCache.get(emailAccount.provider_account_id);
      if (providerAccount === undefined) {
        const providerAccounts = (await supabaseQuery(
          env,
          "provider_accounts",
          `id=eq.${emailAccount.provider_account_id}&select=id,provider,credentials&limit=1`
        )) as any[];
        providerAccount = providerAccounts?.[0] ?? null;
        providerAccountCache.set(emailAccount.provider_account_id, providerAccount);
      }
      if (!providerAccount) throw new Error("provider account not found");

      if (!contact) throw new Error("contact not found");
      if (!step) throw new Error("campaign step not found");

      const personalizedSubject = personalizeTemplate(step.subject || "", contact);
      const personalizedBody = personalizeTemplate(step.body || "", contact);
      creds = typeof providerAccount.credentials === "string" ? JSON.parse(providerAccount.credentials) : providerAccount.credentials;

      const baseUrl = getAppUrl(env) || requestOrigin;
      const unsubscribeToken = await createSignedToken(env, {
        action: "unsubscribe",
        exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
        nonce: createNonce(),
        workspaceId: job.workspace_id,
        email: String(contact.email || "").toLowerCase(),
        campaignId: job.campaign_id
      });
      const unsubscribeUrl = `${baseUrl}/unsubscribe/${unsubscribeToken}`;

      const sentEventId = crypto.randomUUID();
      const openTrackingUrl = `${baseUrl}/track/open/${sentEventId}`;

      let bodyWithUnsubscribe = personalizedBody;
      if (bodyWithUnsubscribe.includes("{{unsubscribe_url}}")) {
        bodyWithUnsubscribe = bodyWithUnsubscribe.replace(/\{\{unsubscribe_url\}\}/gi, unsubscribeUrl);
      } else if (bodyWithUnsubscribe.includes("{{unsubscribe}}")) {
        bodyWithUnsubscribe = bodyWithUnsubscribe.replace(/\{\{unsubscribe\}\}/gi, `<a href="${unsubscribeUrl}">Unsubscribe</a>`);
      } else {
        bodyWithUnsubscribe += `<br/><br/>---<br/>If you no longer want emails from this sender, <a href="${unsubscribeUrl}">unsubscribe here</a>.`;
      }

      const finalBody = await rewriteLinksForClickTracking(bodyWithUnsubscribe, sentEventId, baseUrl, env);
      const emailBodyHtml = `${finalBody}<img src="${openTrackingUrl}" width="1" height="1" style="display:none !important;" alt="" />`;

      if (!providerAccount.provider) {
        throw new Error("missing provider config");
      }
      if (providerAccount.provider !== "resend" && providerAccount.provider !== "smtp") {
        throw new Error(`unsupported provider: ${providerAccount.provider}`);
      }
      if (providerAccount.provider === "smtp" && (!creds || !creds.host || !creds.port || !creds.username || !creds.encryptedPassword)) {
        throw new Error("incomplete smtp provider credentials");
      }

      const isResend = providerAccount.provider === "resend";
      if (isResend) {
        const errorMsg = "This sending method is currently unavailable. Please connect Gmail or Custom SMTP.";
        await supabaseUpdate(env, "email_jobs", job.id, {
          status: "failed",
          locked_at: null,
          lock_token: null,
          error_message: errorMsg,
          updated_at: new Date().toISOString()
        });
        await supabaseInsert(env, "email_events", {
          id: crypto.randomUUID(),
          job_id: job.id,
          campaign_id: job.campaign_id,
          contact_id: job.contact_id,
          event_type: "failed",
          metadata: JSON.stringify({ error: errorMsg, attempt: job.attempt_count }),
          created_at: new Date().toISOString()
        });
        await supabaseRpc(env, "increment_workspace_usage", {
          p_workspace_id: job.workspace_id,
          p_plan_type: planType,
          p_sent_count: 0,
          p_failed_count: 1,
          p_skipped_count: 0
        });
        failed += 1;
        continue;
      }

      const smtpRes = await fetchWithTimeout(`${getAppUrl(env)}/api/dispatch/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.DISPATCH_WORKER_SECRET}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          smtp: {
            host: String(creds.host),
            port: Number(creds.port),
            secure: creds.secure === true || creds.secure === "true",
            username: String(creds.username),
            encryptedPassword: String(creds.encryptedPassword),
            fromEmail: emailAccount.email
          },
          to: contact.email,
          subject: personalizedSubject,
          body: emailBodyHtml,
          unsubscribeUrl,
          jobId: job.id
        })
      });

      if (!smtpRes.ok) {
        const errPayload = (await smtpRes.json().catch(() => ({}))) as { permanent?: boolean; error?: string };
        if (smtpRes.status === 422 || errPayload.permanent) {
          throw Object.assign(new Error(`SMTP dispatch permanent failure: ${smtpRes.status}`), { permanent: true });
        }
        throw new Error(`SMTP dispatch API failed: ${smtpRes.status}`);
      }
      const smtpData = (await smtpRes.json()) as { messageId?: string };
      const providerMessageId = smtpData.messageId || `smtp_${Date.now()}`;

      await supabaseUpdate(env, "email_jobs", job.id, {
        status: "sent",
        locked_at: null,
        lock_token: null,
        provider_message_id: providerMessageId,
        updated_at: new Date().toISOString()
      });

      await supabaseInsert(env, "email_events", {
        id: sentEventId,
        job_id: job.id,
        campaign_id: job.campaign_id,
        contact_id: job.contact_id,
        event_type: "sent",
        provider_message_id: providerMessageId,
        metadata: JSON.stringify({ subject: personalizedSubject, from: emailAccount.email }),
        created_at: new Date().toISOString()
      });

      await supabaseRpc(env, "increment_workspace_usage", {
        p_workspace_id: job.workspace_id,
        p_plan_type: planType,
        p_sent_count: 1,
        p_failed_count: 0,
        p_skipped_count: 0
      });

      sent += 1;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "send failed";
      const isPermanent = Boolean((error as { permanent?: boolean } | null)?.permanent);
      const nextStatus = !isPermanent && job.attempt_count < (job.max_attempts ?? 3) ? "pending" : "failed";
      const sanitizedError = errorMessage
        .replace(/re_[a-zA-Z0-9]{24,48}/g, "[REDACTED_KEY]")
        .replace(/key-[a-zA-Z0-9]{32}/g, "[REDACTED_KEY]");

      await supabaseUpdate(env, "email_jobs", job.id, {
        status: nextStatus,
        locked_at: null,
        lock_token: null,
        error_message: sanitizedError,
        updated_at: new Date().toISOString()
      });

      await supabaseInsert(env, "email_events", {
        id: crypto.randomUUID(),
        job_id: job.id,
        campaign_id: job.campaign_id,
        contact_id: job.contact_id,
        event_type: "failed",
        metadata: JSON.stringify({ error: sanitizedError, attempt: job.attempt_count }),
        created_at: new Date().toISOString()
      });

      await supabaseRpc(env, "increment_workspace_usage", {
        p_workspace_id: job.workspace_id,
        p_plan_type: planType,
        p_sent_count: 0,
        p_failed_count: 1,
        p_skipped_count: 0
      });

      failed += 1;
    }
  }

  return { dispatched: jobs.length, sent, failed, workerId };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

function verifyBearerSecret(authHeader: string | null, expectedSecret: string | undefined): boolean {
  const secret = expectedSecret?.trim() ?? "";
  if (!secret || !authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const providedToken = authHeader.slice(7);
  return timingSafeEqual(toBytes(providedToken), toBytes(secret));
}

async function _handleDispatch(request: Request, env: Env): Promise<Response> {
  const requestId = request.headers.get("x-request-id") || makeRequestId();
  if (!verifyBearerSecret(request.headers.get("Authorization"), env.DISPATCH_WORKER_SECRET)) {
    return workerErrorResponse(requestId, { code: "UNAUTHORIZED", category: "auth", severity: "warning", status: 401, message: "Unauthorized", retryable: false });
  }

  const batchSize = parseInt(env.BATCH_SIZE || "5", 10);
  try {
    const jobs = (await supabaseRpc(env, "claim_due_email_jobs", {
      batch_size: batchSize,
      worker_id: `cf-dispatch-${Date.now()}`
    })) as EmailJob[];

    const response = Response.json(await processJobs(env, jobs, new URL(request.url).origin));
    response.headers.set("x-request-id", requestId);
    return response;
  } catch (error) {
    const appError = normalizeWorkerError(error);
    await insertWorkerErrorEvent(env, {
      requestId,
      route: "/dispatch",
      method: request.method,
      error: appError,
      rawError: error
    });
    return workerErrorResponse(requestId, appError);
  }
}

async function handleTrackOpen(eventId: string, env: Env): Promise<Response> {
  if (isValidUuid(eventId)) {
    try {
      const events = (await supabaseQuery(
        env,
        "email_events",
        `id=eq.${encodeURIComponent(eventId.trim())}&select=job_id,campaign_id,contact_id`
      )) as any[];
    if (events?.[0]) {
      await supabaseInsert(env, "email_events", {
        id: crypto.randomUUID(),
        job_id: events[0].job_id,
        campaign_id: events[0].campaign_id,
        contact_id: events[0].contact_id,
        event_type: "opened",
        metadata: JSON.stringify({ tracked_at: new Date().toISOString() }),
        created_at: new Date().toISOString()
      });
    }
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
    const events = (await supabaseQuery(
      env,
      "email_events",
      `id=eq.${encodeURIComponent(eventId.trim())}&select=job_id,campaign_id,contact_id`
    )) as any[];
    if (events?.[0]) {
      await supabaseInsert(env, "email_events", {
        id: crypto.randomUUID(),
        job_id: events[0].job_id,
        campaign_id: events[0].campaign_id,
        contact_id: events[0].contact_id,
        event_type: "clicked",
        metadata: JSON.stringify({ url, tracked_at: new Date().toISOString() }),
        created_at: new Date().toISOString()
      });
    }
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

async function handleUnsubscribe(token: string, request: Request, env: Env): Promise<Response> {
  const verified = await verifySignedToken(env, token, "unsubscribe");
  if (!verified.ok) {
    return new Response("Invalid unsubscribe token", { status: 400 });
  }

  const { workspaceId, email, campaignId } = verified.payload;
  if (!workspaceId || !email) {
    return new Response("Invalid unsubscribe token", { status: 400 });
  }

  if (request.method === "GET") {
    return new Response(
      "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Unsubscribe</title></head><body><form method=\"POST\"><button type=\"submit\">Confirm Unsubscribe</button></form></body></html>",
      { headers: { "Content-Type": "text/html;charset=UTF-8" } }
    );
  }

  await supabaseInsert(env, "suppression_list", {
    id: crypto.randomUUID(),
    workspace_id: workspaceId,
    email: email.toLowerCase(),
    reason: "unsubscribe",
    created_at: new Date().toISOString()
  });

  await supabaseInsert(env, "unsubscribes", {
    id: crypto.randomUUID(),
    workspace_id: workspaceId,
    campaign_id: campaignId || null,
    email: email.toLowerCase(),
    created_at: new Date().toISOString()
  });

  const contactsRes = (await supabaseQuery(
    env,
    "contacts",
    `workspace_id=eq.${workspaceId}&email=eq.${encodeURIComponent(email)}&select=id`
  )) as any[];

  for (const contact of contactsRes || []) {
    const jobsUrl = `${env.SUPABASE_URL}/rest/v1/email_jobs?contact_id=eq.${contact.id}&status=in.(pending,scheduled)`;
    await fetchWithTimeout(jobsUrl, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        status: "cancelled",
        error_message: "Cancelled: Contact unsubscribed",
        updated_at: new Date().toISOString()
      })
    });
  }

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
  const recipient = String(body.data?.to?.[0] || body.email || "").toLowerCase();
  const providerMessageId = String(body.data?.email_id || body.data?.message_id || body.message_id || "");

  if (!eventType || !providerEventId || !providerMessageId) {
    return workerErrorResponse(requestId, { code: "VALIDATION_ERROR", category: "system", severity: "warning", status: 400, message: "Invalid payload", retryable: false });
  }

  const existing = (await supabaseQuery(
    env,
    "email_events",
    `provider_message_id=eq.${encodeURIComponent(providerMessageId)}&event_type=eq.webhook_${encodeURIComponent(providerEventId)}&select=id&limit=1`
  )) as any[];

  if (existing.length > 0) {
    return Response.json({ received: true, duplicate: true });
  }

  const jobs = (await supabaseQuery(
    env,
    "email_jobs",
    `provider_message_id=eq.${encodeURIComponent(providerMessageId)}&select=id,workspace_id,campaign_id,contact_id&limit=1`
  )) as any[];

  if (!jobs[0]) return workerErrorResponse(requestId, { code: "NOT_FOUND", category: "database", severity: "warning", status: 404, message: "Associated job not found", retryable: false });

  const job = jobs[0];
  await supabaseInsert(env, "email_events", {
    id: crypto.randomUUID(),
    job_id: job.id,
    campaign_id: job.campaign_id,
    contact_id: job.contact_id,
    event_type: `webhook_${providerEventId}`,
    provider_message_id: providerMessageId,
    metadata: JSON.stringify({ provider: "resend", eventType }),
    created_at: new Date().toISOString()
  }, "resolution=ignore-duplicates,return=minimal");

  const shouldSuppress =
    eventType.includes("bounce") ||
    eventType.includes("complaint") ||
    eventType.includes("spam") ||
    eventType.includes("unsubscribe") ||
    eventType.includes("failed");

  if (shouldSuppress && recipient) {
    await supabaseInsert(env, "suppression_list", {
      id: crypto.randomUUID(),
      workspace_id: job.workspace_id,
      email: recipient,
      reason: eventType,
      created_at: new Date().toISOString()
    }, "resolution=ignore-duplicates,return=minimal");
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
