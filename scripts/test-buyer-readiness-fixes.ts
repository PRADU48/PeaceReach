import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { processEmailWebhookPayload, type DbClientLike } from "@/lib/email-webhook";
import { POST as dispatchSendPost } from "@/app/api/dispatch/send/route";
import { POST as paymentWebhookPost } from "@/app/api/payments/webhook/route";
import { GET as warmupCronGet } from "@/app/api/cron/warmup/route";
import { encryptValue } from "@/lib/crypto";

function createInMemoryWebhookDb(): {
  client: DbClientLike;
  events: any[];
  contacts: Map<string, string>;
  jobs: Map<string, { status: string; campaign_id: string; contact_id: string; workspace_id: string }>;
  suppressions: Set<string>;
} {
  const events: any[] = [];
  const contacts = new Map<string, string>([["contact-1", "active"]]);
  const jobs = new Map<string, { status: string; campaign_id: string; contact_id: string; workspace_id: string }>([
    ["job-1", { status: "sent", campaign_id: "camp-1", contact_id: "contact-1", workspace_id: "ws-1" }],
    ["job-2", { status: "pending", campaign_id: "camp-1", contact_id: "contact-1", workspace_id: "ws-1" }]
  ]);
  const suppressions = new Set<string>();
  let lockChain = Promise.resolve();

  const client: DbClientLike = {
    async query(sql: string, params: unknown[] = []) {
      const normalized = sql.replace(/\s+/g, " ").trim();

      if (normalized.startsWith("BEGIN") || normalized.startsWith("COMMIT") || normalized.startsWith("ROLLBACK")) {
        return { rows: [], rowCount: 0 };
      }

      if (normalized.includes("pg_advisory_xact_lock")) {
        // Serialize concurrent calls in test just like Postgres transaction advisory locks
        let release!: () => void;
        const prev = lockChain;
        lockChain = new Promise<void>((resolve) => {
          release = resolve;
        });
        await prev;
        setTimeout(release, 5);
        return { rows: [{ pg_advisory_xact_lock: "" }], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT id, "campaignId", "recipientId", "userId", "toEmail" FROM "EmailLog" WHERE "providerId"')) {
        if (params[0] === "msg-123") {
          return {
            rows: [{ id: "log-1", campaignId: "camp-1", recipientId: "contact-1", userId: "ws-1", toEmail: "lead@example.com" }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      }

      if (normalized.startsWith('SELECT id FROM "SystemEvent" WHERE "eventType"')) {
        const found = events.filter((e) => e.eventType === params[0]);
        return { rows: found.map((e) => ({ id: e.id })), rowCount: found.length };
      }

      if (normalized.startsWith('INSERT INTO "SystemEvent"')) {
        const eventType = String(params[0]);
        if (events.some((e) => e.eventType === eventType)) {
          return { rows: [], rowCount: 0 };
        }
        const parsedMeta = JSON.parse(String(params[2] ?? "{}"));
        const row = {
          id: `evt-${events.length + 1}`,
          eventType,
          event_type: parsedMeta.mappedEvent,
          userId: params[1],
          metadata: params[2]
        };
        events.push(row);
        return { rows: [{ id: row.id }], rowCount: 1 };
      }

      if (normalized.startsWith('UPDATE "Recipient" SET status')) {
        const statusMatch = normalized.match(/status = '([^']+)'/);
        if (statusMatch) {
          contacts.set(String(params[0]), statusMatch[1]!);
        }
        return { rows: [], rowCount: 1 };
      }

      if (normalized.startsWith('UPDATE "EmailLog" SET "deliveryStatus"')) {
        const job = jobs.get("job-1");
        if (job) job.status = "bounced";
        return { rows: [], rowCount: 1 };
      }

      if (normalized.startsWith('UPDATE "EmailJob" SET status = \'CANCELED\'')) {
        const cancelled: any[] = [];
        for (const [id, job] of jobs.entries()) {
          if (job.campaign_id === params[0] && job.contact_id === params[1] && (job.status === "pending" || job.status === "scheduled")) {
            job.status = "cancelled";
            cancelled.push({ id });
          }
        }
        return { rows: cancelled, rowCount: cancelled.length };
      }

      if (normalized.startsWith('INSERT INTO "SuppressionEntry"')) {
        suppressions.add(`${params[0]}:${params[1]}`);
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    }
  };

  return { client, events, contacts, jobs, suppressions };
}

test("email webhook: first delivery succeeds and records event", async () => {
  const db = createInMemoryWebhookDb();
  const result = await processEmailWebhookPayload(db.client, {
    id: "evt_001",
    type: "email.opened",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.duplicate, false);
    assert.equal(result.event, "opened");
  }
  assert.equal(db.events.length, 1);
});

test("email webhook: repeated identical delivery is deduplicated", async () => {
  const db = createInMemoryWebhookDb();
  const payload = {
    id: "evt_dup_1",
    type: "email.bounced",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  };

  const first = await processEmailWebhookPayload(db.client, payload);
  const second = await processEmailWebhookPayload(db.client, payload);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (first.ok && second.ok) {
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
  }
  assert.equal(db.events.length, 1);
  assert.equal(db.contacts.get("contact-1"), "BOUNCED");
  assert.equal(db.jobs.get("job-2")?.status, "cancelled");
});

test("email webhook: concurrent duplicate deliveries insert only once", async () => {
  const db = createInMemoryWebhookDb();
  const payload = {
    id: "evt_concurrent_1",
    type: "email.clicked",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  };

  const [r1, r2] = await Promise.all([
    processEmailWebhookPayload(db.client, payload),
    processEmailWebhookPayload(db.client, payload)
  ]);

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(db.events.length, 1);
  const dupCount = [r1, r2].filter((r) => r.ok && r.duplicate).length;
  assert.equal(dupCount, 1);
});

test("email webhook: missing provider event ID is rejected with 400", async () => {
  const db = createInMemoryWebhookDb();
  const result = await processEmailWebhookPayload(db.client, {
    type: "email.opened",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 400);
  }
  assert.equal(db.events.length, 0);
});

test("email webhook: different events for the same email are all preserved", async () => {
  const db = createInMemoryWebhookDb();
  await processEmailWebhookPayload(db.client, {
    id: "evt_open_1",
    type: "email.opened",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  });
  await processEmailWebhookPayload(db.client, {
    id: "evt_click_1",
    type: "email.clicked",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  });
  await processEmailWebhookPayload(db.client, {
    id: "evt_bounce_1",
    type: "email.bounced",
    data: { email_id: "msg-123", to: ["lead@example.com"] }
  });

  assert.equal(db.events.length, 3);
  assert.deepEqual(
    db.events.map((e) => e.event_type),
    ["opened", "clicked", "bounced"]
  );
});

test("custom SMTP dispatch: /api/dispatch/send dispatches custom SMTP host in dev/test simulation", async () => {
  const prevSecret = process.env.DISPATCH_WORKER_SECRET;
  const prevEncKey = process.env.ENCRYPTION_KEY;
  process.env.DISPATCH_WORKER_SECRET = "test-dispatch-secret-1234567890";
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  try {
    const encryptedPassword = encryptValue("super-secret-smtp-password");
    const req = new Request("http://localhost:3000/api/dispatch/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.DISPATCH_WORKER_SECRET}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        smtp: {
          host: "smtp.example",
          port: 587,
          secure: false,
          username: "dev@example.com",
          encryptedPassword,
          fromEmail: "sender@example.com"
        },
        to: "recipient@example.com",
        subject: "Custom SMTP Test",
        body: "<p>Hello</p>",
        jobId: "job-smtp-test-1"
      })
    });

    const res = await dispatchSendPost(req);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.ok(typeof json.messageId === "string" && json.messageId.length > 0);
  } finally {
    if (prevSecret === undefined) delete process.env.DISPATCH_WORKER_SECRET;
    else process.env.DISPATCH_WORKER_SECRET = prevSecret;
    if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = prevEncKey;
  }
});

test("payment webhook: does not leak internal error details on failure", async () => {
  const req = new Request("http://localhost:3000/api/payments/webhook", {
    method: "POST",
    headers: {
      "x-razorpay-signature": "invalid-sig",
      "Content-Type": "application/json"
    },
    body: "{invalid-json"
  });

  const res = await paymentWebhookPost(req);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error?.message || body.error, "Webhook processing failed");
});

test("warmup cron: returns retired status cleanly with valid cron auth", async () => {
  const prevCronSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-cron-secret-1234567890";
  try {
    const req = new Request("http://localhost:3000/api/cron/warmup", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }
    });
    const res = await warmupCronGet(req);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.retired, true);
  } finally {
    if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCronSecret;
  }
});

test("static invariants: worker has no Custom SMTP block or unreachable Resend block, and Gmail tab has no required fromEmail", () => {
  const workerSrc = fs.readFileSync(path.join(process.cwd(), "cloudflare-worker/src/index.ts"), "utf8");
  assert.equal(workerSrc.includes("Custom SMTP is currently unavailable"), false);
  assert.equal(workerSrc.includes("https://api.resend.com/emails"), false);

  const smtpFormSrc = fs.readFileSync(path.join(process.cwd(), "components/smtp-form.tsx"), "utf8");
  const gmailSectionMatch = smtpFormSrc.match(/\{provider === "gmail" && \(([\s\S]*?)\{provider === "smtp"/);
  assert.ok(gmailSectionMatch, "Expected gmail and smtp sections in smtp-form.tsx");
  assert.equal(gmailSectionMatch[1]!.includes('id="fromEmail"'), false);

  const vercelJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"));
  const cronPaths = (vercelJson.crons || []).map((c: { path: string }) => c.path);
  assert.equal(cronPaths.includes("/api/cron/warmup"), false);
});

test("readiness endpoint: unauthenticated /api/health/ready omits internal details", async () => {
  const { GET: readyGet } = await import("@/app/api/health/ready/route");
  const req = new Request("http://localhost:3000/api/health/ready", {
    headers: { "x-forwarded-for": "198.51.100.10" }
  });
  const res = await readyGet(req);
  const json = await res.json();
  // Regardless of DB availability (200 or 503), internal runtime/snapshot must not leak publicly
  assert.equal(JSON.stringify(json).includes("lastErrorMessage"), false);
  assert.equal(JSON.stringify(json).includes("runtime"), false);
  assert.equal(JSON.stringify(json).includes("poolMax"), false);
});

test("campaign check: rejects cross-site POST without valid Origin", async () => {
  const { POST: checkPost } = await import("@/app/api/campaigns/check/route");
  const req = new Request("http://localhost:3000/api/campaigns/check", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "https://evil.example"
    },
    body: JSON.stringify({ subject: "Hi", message: "Hello", recipientsRaw: "a@example.com" })
  });
  const res = await checkPost(req);
  assert.equal(res.status, 403);
});
