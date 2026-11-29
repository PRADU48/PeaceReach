import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { processEmailWebhookPayload, type DbClientLike } from "../lib/email-webhook";
import { isEmailSuppressed } from "../lib/deliverability-store";

test("Queue recovery SQL uses canonical PascalCase tables without ::uuid casts", async () => {
  const src = await readFile("lib/queue-recovery.ts", "utf8");
  assert.ok(src.includes('"SuppressionEntry"'));
  assert.ok(src.includes('"UnsubscribeToken"'));
  assert.ok(src.includes('s."userId" = j."userId"'));
  assert.equal(src.includes("suppression_list"), false);
  assert.equal(src.includes("FROM unsubscribes"), false);
  assert.equal(src.includes("::uuid"), false);
});

test("Cloudflare Worker and email-webhook use canonical PascalCase schema", async () => {
  const workerSrc = await readFile("cloudflare-worker/src/index.ts", "utf8");
  assert.equal(workerSrc.includes('"email_events"'), false);
  assert.equal(workerSrc.includes('"email_jobs"'), false);
  assert.equal(workerSrc.includes('"suppression_list"'), false);
  assert.equal(workerSrc.includes('"unsubscribes"'), false);
  assert.equal(workerSrc.includes('"contacts"'), false);
  assert.ok(workerSrc.includes('"SuppressionEntry"'));
  assert.ok(workerSrc.includes('"EmailLog"'));
  assert.ok(workerSrc.includes("/rest/v1/EmailJob"));
  assert.ok(workerSrc.includes('"Recipient"'));

  const webhookSrc = await readFile("lib/email-webhook.ts", "utf8");
  assert.equal(webhookSrc.includes("email_events"), false);
  assert.equal(webhookSrc.includes("email_jobs"), false);
  assert.equal(webhookSrc.includes("suppression_list"), false);
  assert.equal(webhookSrc.includes("FROM contacts"), false);
  assert.equal(webhookSrc.includes("UPDATE contacts"), false);
});

test("processEmailWebhookPayload handles bounce, unsubscribe, and duplicate idempotency on canonical tables", async () => {
  const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
  let duplicateCheck = false;

  const mockClient: DbClientLike = {
    async query(sql: string, params?: unknown[]) {
      queries.push({ sql, params });
      if (sql.includes('FROM "EmailLog"')) {
        return {
          rows: [
            {
              id: "log-1",
              campaignId: "cmp-1",
              recipientId: "rec-1",
              userId: "user-1",
              toEmail: "lead@example.com"
            }
          ]
        };
      }
      if (sql.includes('FROM "SystemEvent"')) {
        return { rows: duplicateCheck ? [{ id: "evt-existing" }] : [] };
      }
      if (sql.includes('UPDATE "EmailJob"')) {
        return { rows: [{ id: "job-2" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
  };

  const bounceRes = await processEmailWebhookPayload(mockClient, {
    type: "email.bounced",
    id: "evt-bounce-1",
    data: { email_id: "msg-1", to: ["Lead@Example.com"] }
  });
  assert.deepEqual(bounceRes, { ok: true, duplicate: false, event: "bounced" });
  assert.ok(queries.some((q) => q.sql.includes('UPDATE "Recipient" SET status = \'BOUNCED\'')));
  assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "SuppressionEntry"') && q.params?.includes("lead@example.com")));
  assert.ok(queries.some((q) => q.sql.includes('UPDATE "EmailJob"') && q.sql.includes("status = 'CANCELED'")));

  queries.length = 0;
  const unsubRes = await processEmailWebhookPayload(mockClient, {
    type: "email.unsubscribed",
    id: "evt-unsub-1",
    data: { email_id: "msg-1", to: ["lead@example.com"] }
  });
  assert.deepEqual(unsubRes, { ok: true, duplicate: false, event: "unsubscribed" });
  assert.ok(queries.some((q) => q.sql.includes('UPDATE "Recipient" SET status = \'UNSUBSCRIBED\'')));
  assert.ok(queries.some((q) => q.sql.includes('INSERT INTO "SuppressionEntry"')));

  queries.length = 0;
  duplicateCheck = true;
  const dupRes = await processEmailWebhookPayload(mockClient, {
    type: "email.bounced",
    id: "evt-bounce-1",
    data: { email_id: "msg-1", to: ["lead@example.com"] }
  });
  assert.deepEqual(dupRes, { ok: true, duplicate: true, event: "bounced" });
  assert.equal(queries.some((q) => q.sql.includes('INSERT INTO "SuppressionEntry"')), false);
});

test("Legacy session cookies are rejected across auth, middleware, and API routes", async () => {
  const filesToCheck = [
    "middleware.ts",
    "lib/api-access.ts",
    "lib/error-core.ts",
    "app/api/me/route.ts",
    "app/api/me/plan/route.ts",
    "app/api/onboarding/progress/route.ts",
    "app/api/payments/history/route.ts",
    "app/api/deliverability/overview/route.ts"
  ];

  for (const file of filesToCheck) {
    const content = await readFile(file, "utf8");
    const activeLines = content
      .split("\n")
      .filter((line) => !line.includes(".cookies.delete("));
    const joined = activeLines.join("\n");
    assert.equal(joined.includes("pacereach_token"), false, `${file} still references pacereach_token`);
    assert.equal(joined.includes("pacereach_session="), false, `${file} still checks pacereach_session=`);
  }

  const mwSrc = await readFile("middleware.ts", "utf8");
  assert.ok(mwSrc.includes("hasValidSessionVersion"));
});

test("Campaign queue enforces both SuppressionEntry and Recipient status before sending and fails closed in production", async () => {
  const queueSrc = await readFile("lib/campaign-queue.ts", "utf8");
  assert.ok(queueSrc.includes('["BOUNCED", "UNSUBSCRIBED", "REPLIED", "FAILED"].includes(recipientStatus)'));
  assert.ok(queueSrc.includes("enforceSuppressionBeforeSend(job.userId, job.recipient.email)"));

  const prevEnv = process.env.NODE_ENV;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    await assert.rejects(() => isEmailSuppressed("phase1-test-user", "suppressed-user@example.com"));
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
  }
});
