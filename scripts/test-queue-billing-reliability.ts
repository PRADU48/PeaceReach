import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { processWebhookQueue } from "../lib/billing/service";
import workerDefaultExport from "../cloudflare-worker/src/index";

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
