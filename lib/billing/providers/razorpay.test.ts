import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { AppError } from "@/lib/error-core";
import { dbClient } from "@/lib/drizzle-client";
import {
  assertRazorpayConfigured,
  getMissingRazorpayCheckoutEnvVars,
  getOrCreateRazorpayPlanId
} from "@/lib/billing/providers/razorpay";
import { validateRuntimeEnv } from "@/lib/env";
import { getPricingCheckoutState, isPaidCheckoutEnabled } from "@/lib/payment-gateway";

const BILLING_ENV_KEYS = [
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "RAZORPAY_LITE_PLAN_ID",
  "RAZORPAY_STARTER_PLAN_ID",
  "PAYMENTS_ENABLED"
] as const;

function withBillingEnv(env: Partial<Record<(typeof BILLING_ENV_KEYS)[number], string>>, fn: () => void | Promise<void>) {
  const previous = new Map<string, string | undefined>();
  for (const key of BILLING_ENV_KEYS) {
    previous.set(key, process.env[key]);
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(env)) {
    process.env[key] = value;
  }

  const cleanup = () => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };

  try {
    const res = fn();
    if (res instanceof Promise) {
      return res.then(cleanup, (err) => {
        cleanup();
        throw err;
      });
    }
    cleanup();
  } catch (err) {
    cleanup();
    throw err;
  }
}

test("checkout env detection reports missing credential variable names only", () => {
  withBillingEnv({ RAZORPAY_KEY_ID: "rzp_test_key" }, () => {
    assert.deepEqual(getMissingRazorpayCheckoutEnvVars("starter"), [
      "RAZORPAY_KEY_SECRET",
      "RAZORPAY_WEBHOOK_SECRET"
    ]);
  });
});

test("env validation does not require plan IDs", () => {
  withBillingEnv({
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "secret",
    RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
  }, () => {
    assert.deepEqual(getMissingRazorpayCheckoutEnvVars("lite"), []);
    assert.deepEqual(getMissingRazorpayCheckoutEnvVars("starter"), []);
  });
});

test("missing Razorpay credentials throw stable billing provider error", () => {
  withBillingEnv({}, () => {
    assert.throws(
      () => assertRazorpayConfigured(),
      (error) => {
        assert.equal(error instanceof AppError, true);
        assert.equal((error as AppError).code, "BILLING_PROVIDER_NOT_CONFIGURED");
        assert.equal((error as AppError).status, 503);
        assert.deepEqual((error as AppError).details?.missingEnvVars, [
          "RAZORPAY_KEY_ID",
          "RAZORPAY_KEY_SECRET",
          "RAZORPAY_WEBHOOK_SECRET"
        ]);
        return true;
      }
    );
  });
});

test("PAYMENTS_ENABLED=false disables checkout before Razorpay calls", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withBillingEnv({ PAYMENTS_ENABLED: "false" }, async () => {
      globalThis.fetch = async () => {
        throw new Error("Razorpay should not be called while payments are disabled");
      };

      const { POST } = await import("@/app/api/payments/create-order/route");
      const response = await POST(new Request("http://localhost:3000/api/payments/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000"
        },
        body: JSON.stringify({ planId: "lite", billingCycle: "monthly" })
      }));
      const json = await response.json();

      assert.equal(response.status, 503);
      assert.equal(json.success, false);
      assert.equal(json.error?.code, "PAYMENTS_DISABLED");
      assert.equal(
        json.error?.message,
        "Paid checkout is temporarily unavailable. Free beta access is currently active."
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("missing or invalid Razorpay env does not crash when payments are disabled", async () => {
  await withBillingEnv({
    PAYMENTS_ENABLED: "false",
    RAZORPAY_KEY_ID: "invalid-key-id",
    RAZORPAY_KEY_SECRET: "",
    RAZORPAY_WEBHOOK_SECRET: ""
  }, async () => {
    const { POST } = await import("@/app/api/payments/create-order/route");
    const response = await POST(new Request("http://localhost:3000/api/payments/subscription/create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000"
      },
      body: JSON.stringify({ planId: "lite", billingCycle: "monthly" })
    }));
    const json = await response.json();

    assert.equal(response.status, 503);
    assert.equal(json.error?.code, "PAYMENTS_DISABLED");
  });
});

test("PAYMENTS_ENABLED=true validates provider configuration before checkout", async () => {
  await withBillingEnv({ PAYMENTS_ENABLED: "true" }, async () => {
    const { POST } = await import("@/app/api/payments/create-order/route");
    const response = await POST(new Request("http://localhost:3000/api/payments/create-order", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000"
      },
      body: JSON.stringify({ planId: "lite", billingCycle: "monthly" })
    }));
    const json = await response.json();

    assert.equal(response.status, 503);
    assert.equal(json.error?.code, "BILLING_PROVIDER_NOT_CONFIGURED");
  });
});

test("production env validation requires Razorpay only when payments are enabled", () => {
  const baseProductionEnv = {
    NODE_ENV: "production",
    APP_URL: "https://pacereach.com",
    DATABASE_URL: "postgresql://postgres:postgres@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
    SUPABASE_SERVICE_ROLE_KEY: "secret-key-role-service-role-supabase",
    NEXT_PUBLIC_SUPABASE_URL: "https://cpcwynsnmdjokkereuue.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_24TNftl6Ew2vZ0JIBinWMQ_ZsFSs94g",
    ENCRYPTION_KEY: "04be4dc072012352e4da846736e1cc882d1cd09c3ef154c352733e1cfa64cb14",
    ADMIN_EMAILS: "admin@example.com",
    LEGAL_SUPPORT_EMAIL: "support@example.com",
    JWT_SECRET: "test-only-secret-for-billing-tests-12345678",
    FREE_BETA_ENABLED: "true",
    FREE_BETA_DEFAULT_PLAN: "lite",
    FREE_BETA_PUBLIC_MAX_USERS: "25",
    FREE_BETA_FOUNDER_RESERVED_SEATS: "1",
    FREE_BETA_TOTAL_MAX_USERS: "26",
    FOUNDER_EMAILS: "founder@example.com"
  };

  assert.doesNotThrow(() => {
    validateRuntimeEnv({
      mode: "production",
      env: { ...baseProductionEnv, PAYMENTS_ENABLED: "false" } as any,
      throwOnError: true
    });
  });

  assert.throws(() => {
    validateRuntimeEnv({
      mode: "production",
      env: { ...baseProductionEnv, PAYMENTS_ENABLED: "true" } as any,
      throwOnError: true
    });
  }, /RAZORPAY_KEY_ID/);
});

test("payment feature flag and pricing checkout state disable paid UI", () => {
  assert.equal(isPaidCheckoutEnabled({ PAYMENTS_ENABLED: "false" }), false);
  assert.equal(isPaidCheckoutEnabled({ PAYMENTS_ENABLED: "true" }), true);

  const liteState = getPricingCheckoutState({
    paymentsEnabled: false,
    freeBetaEnabled: true,
    planId: "lite",
    userPlanId: null,
    isRazorpayConfigured: false,
    hasPromoCode: false,
    isPurchasing: false
  });
  assert.equal(liteState.freeBetaLitePath, true);
  assert.equal(liteState.disableCheckoutButton, false);
  assert.equal(liteState.disablePromoInput, true);
  assert.equal(liteState.statusMessage, "Free beta active. Paid plans coming soon.");

  const starterState = getPricingCheckoutState({
    paymentsEnabled: false,
    freeBetaEnabled: true,
    planId: "starter",
    userPlanId: null,
    isRazorpayConfigured: false,
    hasPromoCode: false,
    isPurchasing: false
  });
  assert.equal(starterState.disableCheckoutButton, true);
  assert.equal(starterState.statusMessage, "Paid plans coming soon.");
});

test("existing provider plan mapping returns stored plan ID", async () => {
  const originalQuery = Pool.prototype.query;
  const dbRows = [{ provider_plan_id: "plan_existing_db_id" }];
  
  Pool.prototype.query = async function (sql: string, _params?: any[]) {
    if (sql.includes("SELECT provider_plan_id")) {
      return { rows: dbRows };
    }
    return { rows: [] };
  } as any;

  try {
    await withBillingEnv({
      RAZORPAY_KEY_ID: "rzp_test_key",
      RAZORPAY_KEY_SECRET: "secret",
      RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
    }, async () => {
      const planId = await getOrCreateRazorpayPlanId("lite");
      assert.equal(planId, "plan_existing_db_id");
    });
  } finally {
    Pool.prototype.query = originalQuery;
  }
});

test("missing provider plan mapping creates a Razorpay plan with correct parameters", async () => {
  const originalQuery = Pool.prototype.query;
  const originalFetch = globalThis.fetch;

  let insertCalled = false;
  let fetchCalled = false;

  Pool.prototype.query = async function (sql: string, params?: any[]) {
    if (sql.includes("SELECT provider_plan_id")) {
      return { rows: insertCalled ? [{ provider_plan_id: "plan_created_123" }] : [] };
    }
    if (sql.includes("INSERT INTO billing_provider_plans")) {
      insertCalled = true;
      assert.equal(params?.[0], "razorpay"); // provider
      assert.equal(params?.[1], "lite"); // internalPlanId
      assert.equal(params?.[2], "plan_created_123"); // providerPlanId
      assert.equal(params?.[3], 900); // amount
      assert.equal(params?.[4], "USD"); // currency
      assert.equal(params?.[5], "monthly"); // period
      assert.equal(params?.[6], 1); // interval
      return { rows: [] };
    }
    return { rows: [] };
  } as any;

  globalThis.fetch = async function (url: string, init?: any) {
    if (url.includes("/plans")) {
      fetchCalled = true;
      const body = JSON.parse(init.body);
      assert.equal(body.period, "monthly");
      assert.equal(body.interval, 1);
      assert.equal(body.item.amount, 900);
      assert.equal(body.item.currency, "USD");
      assert.equal(body.item.name, "PaceReach Lite");
      return {
        ok: true,
        json: async () => ({ id: "plan_created_123", entity: "plan" })
      };
    }
    return { ok: true, json: async () => ({}) };
  } as any;

  try {
    await withBillingEnv({
      RAZORPAY_KEY_ID: "rzp_test_key",
      RAZORPAY_KEY_SECRET: "secret",
      RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
    }, async () => {
      const planId = await getOrCreateRazorpayPlanId("lite");
      assert.equal(planId, "plan_created_123");
      assert.equal(insertCalled, true);
      assert.equal(fetchCalled, true);
    });
  } finally {
    Pool.prototype.query = originalQuery;
    globalThis.fetch = originalFetch;
  }
});

test("race condition insertion returns the mapping that won the race", async () => {
  const originalQuery = Pool.prototype.query;
  let insertCount = 0;

  Pool.prototype.query = async function (sql: string, _params?: any[]) {
    if (sql.includes("SELECT provider_plan_id")) {
      return { rows: insertCount > 0 ? [{ provider_plan_id: "plan_race_winner" }] : [] };
    }
    if (sql.includes("INSERT INTO billing_provider_plans")) {
      insertCount++;
      const err = new Error("unique constraint violation");
      (err as any).code = "23505";
      throw err;
    }
    return { rows: [] };
  } as any;

  try {
    await withBillingEnv({
      RAZORPAY_KEY_ID: "rzp_test_key",
      RAZORPAY_KEY_SECRET: "secret",
      RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
      RAZORPAY_LITE_PLAN_ID: "plan_lite_env"
    }, async () => {
      const planId = await getOrCreateRazorpayPlanId("lite");
      assert.equal(planId, "plan_race_winner");
      assert.equal(insertCount, 1);
    });
  } finally {
    Pool.prototype.query = originalQuery;
  }
});

test("unknown plans are not auto-provisioned", async () => {
  await withBillingEnv({
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "secret",
    RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
  }, async () => {
    await assert.rejects(
      () => getOrCreateRazorpayPlanId("unknown"),
      (error: any) => {
        assert.equal(error instanceof AppError, true);
        assert.equal(error.code, "SERVICE_UNAVAILABLE");
        return true;
      }
    );
  });
});

test("subscription creation uses resolved provider plan ID", async () => {
  const originalQuery = Pool.prototype.query;
  const originalFetch = globalThis.fetch;
  const originalTransaction = dbClient.$transaction;
  
  Pool.prototype.query = async function (sql: string, _params?: any[]) {
    if (sql.includes("SELECT provider_plan_id")) {
      return { rows: [{ provider_plan_id: "plan_resolved_123" }] };
    }
    return { rows: [] };
  } as any;

  dbClient.$transaction = async function (ops: any) {
    const clientMock = {
      query: async () => ({ rows: [] })
    };
    return ops(clientMock);
  };

  let subscriptionPlanIdUsed = "";
  globalThis.fetch = async function (url: string, init?: any) {
    if (url.includes("/subscriptions")) {
      const body = JSON.parse(init.body);
      subscriptionPlanIdUsed = body.plan_id;
      return {
        ok: true,
        json: async () => ({ id: "sub_123", status: "created" })
      };
    }
    return { ok: true, json: async () => ({}) };
  } as any;

  try {
    await withBillingEnv({
      RAZORPAY_KEY_ID: "rzp_test_key",
      RAZORPAY_KEY_SECRET: "secret",
      RAZORPAY_WEBHOOK_SECRET: "webhook_secret",
    }, async () => {
      const { createSubscriptionCheckoutSession } = await import("@/lib/billing/service");
      const result = await createSubscriptionCheckoutSession({
        userId: "user_123",
        userEmail: "user@example.com",
        planId: "lite",
        billingCycle: "monthly"
      });
      assert.equal(result.providerPlanId, "plan_resolved_123");
      assert.equal(subscriptionPlanIdUsed, "plan_resolved_123");
    });
  } finally {
    Pool.prototype.query = originalQuery;
    globalThis.fetch = originalFetch;
    dbClient.$transaction = originalTransaction;
  }
});
