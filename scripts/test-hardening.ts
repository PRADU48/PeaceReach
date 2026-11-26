import test from "node:test";
import assert from "node:assert/strict";
import { isValidCronRequest } from "../lib/cron-auth";
import { getSiteDomain, getSiteUrl, normalizeSiteUrl, requireSiteUrl } from "../lib/site";
import { POST as deliveryWebhookPost } from "../app/api/webhooks/delivery/route";
import { GET as oauthGoogleGet } from "../app/api/auth/oauth/google/route";
import { recoverEmailQueueJobs } from "../lib/queue-recovery";

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    previous[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  return Promise.resolve()
    .then(() => fn())
    .finally(() => {
      for (const key of Object.keys(vars)) {
        if (previous[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previous[key];
        }
      }
    });
}

test("isValidCronRequest accepts CRON_SECRET or INTERNAL_WORKER_SECRET and fails closed", async () => {
  await withEnv({ CRON_SECRET: undefined, INTERNAL_WORKER_SECRET: undefined }, () => {
    const req = new Request("https://example.com/api/cron/billing", {
      headers: { authorization: "Bearer anything" }
    });
    assert.equal(isValidCronRequest(req), false);
  });

  await withEnv({ CRON_SECRET: "cron-secret-123", INTERNAL_WORKER_SECRET: "worker-secret-456" }, () => {
    const reqCron = new Request("https://example.com/api/cron/billing", {
      headers: { authorization: "Bearer cron-secret-123" }
    });
    const reqWorker = new Request("https://example.com/api/cron/billing", {
      headers: { authorization: "Bearer worker-secret-456" }
    });
    const reqBad = new Request("https://example.com/api/cron/billing", {
      headers: { authorization: "Bearer wrong-secret" }
    });
    assert.equal(isValidCronRequest(reqCron), true);
    assert.equal(isValidCronRequest(reqWorker), true);
    assert.equal(isValidCronRequest(reqBad), false);
  });
});

test("white-label site URL helpers normalize APP_URL and fail closed in production", async () => {
  assert.equal(normalizeSiteUrl("https://mybrand.io/"), "https://mybrand.io");
  assert.equal(normalizeSiteUrl("ftp://mybrand.io"), null);

  await withEnv({ APP_URL: "https://outreach.acme.co/", NODE_ENV: "production" }, () => {
    assert.equal(getSiteUrl(), "https://outreach.acme.co");
    assert.equal(requireSiteUrl(), "https://outreach.acme.co");
    assert.equal(getSiteDomain(), "outreach.acme.co");
  });

  await withEnv(
    {
      APP_URL: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      BASE_URL: undefined,
      NEXTAUTH_URL: undefined,
      AUTH_URL: undefined,
      NODE_ENV: "production"
    },
    () => {
      assert.throws(() => requireSiteUrl(), /APP_URL must be configured in production/);
    }
  );
});

test("delivery webhook fails closed without DELIVERABILITY_WEBHOOK_SECRET and rejects CRON_SECRET fallback", async () => {
  await withEnv({ DELIVERABILITY_WEBHOOK_SECRET: undefined, CRON_SECRET: "cron-secret-only", NODE_ENV: "development" }, async () => {
    const req = new Request("https://example.com/api/webhooks/delivery", {
      method: "POST",
      headers: {
        authorization: "Bearer cron-secret-only",
        "content-type": "application/json"
      },
      body: JSON.stringify({ event: "bounce", email: "test@example.com" })
    });
    const res = await deliveryWebhookPost(req);
    assert.equal(res.status, 401);
  });
});

test("recoverEmailQueueJobs returns safe zero counts in local dev without DB", async () => {
  await withEnv({ NODE_ENV: "development", DATABASE_URL: undefined, SUPABASE_DB_URL: undefined }, async () => {
    const result = await recoverEmailQueueJobs({ reason: "cron_queue_recovery" });
    assert.deepEqual(result, { recoveredCount: 0, cancelledCount: 0 });
  });
});

test("OAuth endpoint rejects third-party login and signup modes", async () => {
  const loginRes = await oauthGoogleGet(new Request("https://example.com/api/auth/oauth/google?mode=login"));
  const signupRes = await oauthGoogleGet(new Request("https://example.com/api/auth/oauth/google?mode=signup"));
  assert.equal(loginRes.status, 403);
  assert.equal(signupRes.status, 403);
});
