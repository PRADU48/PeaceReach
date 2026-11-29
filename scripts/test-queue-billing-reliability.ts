import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { processWebhookQueue } from "../lib/billing/service";
import workerDefaultExport from "../cloudflare-worker/src/index";
import { encryptValue } from "../lib/crypto";
import {
  filterEligibleSendingAccounts,
  resolveEmailProvider,
  validateSendingAccountEligibility
} from "../lib/smtp-eligibility";

test("Queue concurrency & deferral: per-user lease, PROCESSING guard, and sendAt backoff exist", async () => {
  const queueSrc = await readFile("lib/campaign-queue.ts", "utf8");

  // Per-user lease in processDueQueueForUser
  assert.ok(queueSrc.includes("queue_worker_user_${userId}"));
  assert.ok(queueSrc.includes("acquireQueueWorkerLease"));
  assert.ok(queueSrc.includes("releaseQueueWorkerLease"));

  // NOT EXISTS PROCESSING guard in claimPendingJobsAtomic
  assert.ok(queueSrc.includes("ej_proc.status = 'PROCESSING'"));
  assert.ok(queueSrc.includes("WHERE status = 'PROCESSING'"));

  // Deferral pushes sendAt forward and restores attempts
  assert.ok(queueSrc.includes("attempts = GREATEST(0, attempts - 1)"));
  assert.ok(queueSrc.includes("deferMinutes = 15"));
});

test("Queue bulk launch: uses batched suppression and 500-row chunked INSERT", async () => {
  const queueSrc = await readFile("lib/campaign-queue.ts", "utf8");
  assert.ok(queueSrc.includes("getSuppressedEmailsSet"));
  assert.ok(queueSrc.includes("INSERT_CHUNK_SIZE = 500"));
});

test("Billing reconciliation: filters active/pending/past_due, orders by updatedAt ASC, and is removed from 1-min worker", async () => {
  const billingSrc = await readFile("lib/billing/service.ts", "utf8");
  assert.ok(billingSrc.includes("status IN ('ACTIVE', 'PENDING', 'PAST_DUE')"));
  assert.ok(billingSrc.includes('ORDER BY "updatedAt" ASC'));

  const workerRouteSrc = await readFile("app/api/internal/worker/route.ts", "utf8");
  assert.equal(workerRouteSrc.includes("runBillingReconciliation"), false);
});

test("Admin cron summary: bounded to 7 days, LIMIT 200, and excludes retired warmup", async () => {
  const adminDataSrc = await readFile("lib/admin-data.ts", "utf8");
  assert.ok(adminDataSrc.includes("INTERVAL '7 days'"));
  assert.ok(adminDataSrc.includes("LIMIT 200"));
  assert.equal(adminDataSrc.includes('"warmup"'), false);
});

test("Webhook pump limit: validates explicit bounds instead of silently clamping", async () => {
  await assert.rejects(() => processWebhookQueue({ limit: 0 }), /between 1 and 100/i);
  await assert.rejects(() => processWebhookQueue({ limit: 101 }), /between 1 and 100/i);
});

test("Cloudflare Worker /dispatch: retired with 410 Gone to prevent split-brain bypass", async () => {
  const res = await workerDefaultExport.fetch(
    new Request("https://worker.example.com/dispatch", { method: "POST" }),
    {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_DB_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
      DISPATCH_WORKER_SECRET: "dispatch-secret",
      INTERNAL_WORKER_SECRET: "internal-secret",
      ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      TOKEN_SIGNING_SECRET: "signing-secret-123456",
      APP_URL: "https://app.example.com",
      BATCH_SIZE: "5",
      MAX_RUNTIME_MS: "45000",
      ENVIRONMENT: "test"
    }
  );
  assert.equal(res.status, 410);
  const body = await res.json();
  assert.equal(body.error.code, "ROUTE_RETIRED");
});

test("SMTP eligibility: allows Gmail OAuth, Gmail API, and valid custom SMTP; blocks unsupported or disconnected accounts", () => {
  assert.equal(resolveEmailProvider("gmail"), "gmail");
  assert.equal(resolveEmailProvider("gmail-api"), "gmail");
  assert.equal(resolveEmailProvider("smtp.sendgrid.net"), "smtp");
  assert.equal(resolveEmailProvider("resend"), "resend");

  const gmailValid = {
    userId: "u1",
    host: "gmail",
    port: 443,
    username: "user@gmail.com",
    encryptedPassword: encryptValue(JSON.stringify({ refreshToken: "rt_123", status: "connected" })),
    fromEmail: "user@gmail.com",
    secure: true
  };
  const gmailApiValid = {
    ...gmailValid,
    host: "gmail-api"
  };
  const gmailDisconnected = {
    ...gmailValid,
    encryptedPassword: encryptValue(JSON.stringify({ refreshToken: "rt_123", status: "reconnect_required" }))
  };
  const customSmtpValid = {
    userId: "u1",
    host: "smtp.sendgrid.net",
    port: 587,
    username: "apikey",
    encryptedPassword: encryptValue("sg-secret-password"),
    fromEmail: "sales@acme.com",
    secure: false
  };
  const customSmtpBadPort = {
    ...customSmtpValid,
    port: 9999
  };
  const unsupportedResend = {
    userId: "u1",
    host: "resend",
    port: 443,
    username: "resend",
    encryptedPassword: encryptValue("re_123456"),
    fromEmail: "sales@acme.com",
    secure: true
  };

  assert.equal(validateSendingAccountEligibility(gmailValid).eligible, true);
  assert.equal(validateSendingAccountEligibility(gmailApiValid).eligible, true);
  assert.equal(validateSendingAccountEligibility(customSmtpValid).eligible, true);
  assert.equal(validateSendingAccountEligibility(gmailDisconnected).eligible, false);
  assert.equal(validateSendingAccountEligibility(gmailDisconnected).reason, "gmail_reconnect_required");
  assert.equal(validateSendingAccountEligibility(customSmtpBadPort).eligible, false);
  assert.equal(validateSendingAccountEligibility(customSmtpBadPort).reason, "invalid_smtp_credentials");
  assert.equal(validateSendingAccountEligibility(unsupportedResend).eligible, false);
  assert.equal(validateSendingAccountEligibility(unsupportedResend).reason, "unsupported_provider");

  const filtered = filterEligibleSendingAccounts([gmailDisconnected, customSmtpValid, unsupportedResend]);
  assert.equal(filtered.eligibleAccounts.length, 1);
  assert.equal(filtered.eligibleAccounts[0]?.host, "smtp.sendgrid.net");
  assert.equal(filtered.hasGmailReconnectRequired, true);
  assert.equal(filtered.hasUnsupportedOrInvalid, true);
});

test("Campaign launch & worker consistency: shared active campaign limit and aligned worker batch/timeout", async () => {
  const launchSrc = await readFile("app/api/campaigns/launch/route.ts", "utf8");
  const queueSrc = await readFile("lib/campaign-queue.ts", "utf8");
  const workerSrc = await readFile("app/api/internal/worker/route.ts", "utf8");
  const wranglerSrc = await readFile("cloudflare-worker/wrangler.toml", "utf8");

  assert.ok(launchSrc.includes("assertActiveCampaignLimit"));
  assert.ok(queueSrc.includes("export async function assertActiveCampaignLimit"));
  assert.ok(queueSrc.includes("filterEligibleSendingAccounts"));
  assert.ok(queueSrc.includes("resolveEmailProvider"));

  assert.ok(queueSrc.includes("const BATCH_SIZE = 2"));
  assert.ok(workerSrc.includes("processDueQueue(2)"));
  assert.ok(workerSrc.includes("9000"));
  assert.ok(wranglerSrc.includes('BATCH_SIZE = "2"'));
  assert.ok(wranglerSrc.includes('MAX_RUNTIME_MS = "9000"'));
});

test("SMTP form reliability: guards against duplicate test requests and clears stale testResult", async () => {
  const smtpFormSrc = await readFile("components/smtp-form.tsx", "utf8");
  assert.ok(smtpFormSrc.includes("testingId"));
  assert.ok(smtpFormSrc.includes("actionSeqRef"));
  assert.ok(smtpFormSrc.includes("if (testingId || deletingId || loading) return"));
  assert.ok(smtpFormSrc.includes("setTestResult(null)"));
});
