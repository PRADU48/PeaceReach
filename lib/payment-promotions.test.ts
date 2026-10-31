import test from "node:test";
import assert from "node:assert/strict";
import {
  getPromoDefinitions,
  resolvePaymentPricing,
  validatePromoCode
} from "@/lib/payment-promotions";

function withPromoEnv<T>(env: { NODE_ENV?: string; PROMO_CODES_JSON?: string | undefined }, fn: () => T): T {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousPromoConfig = process.env.PROMO_CODES_JSON;

  if (env.NODE_ENV === undefined) {
    delete mutableEnv.NODE_ENV;
  } else {
    mutableEnv.NODE_ENV = env.NODE_ENV;
  }

  if (env.PROMO_CODES_JSON === undefined) {
    delete process.env.PROMO_CODES_JSON;
  } else {
    process.env.PROMO_CODES_JSON = env.PROMO_CODES_JSON;
  }

  try {
    return fn();
  } finally {
    if (previousNodeEnv === undefined) {
      delete mutableEnv.NODE_ENV;
    } else {
      mutableEnv.NODE_ENV = previousNodeEnv;
    }

    if (previousPromoConfig === undefined) {
      delete process.env.PROMO_CODES_JSON;
    } else {
      process.env.PROMO_CODES_JSON = previousPromoConfig;
    }
  }
}

test("production without PROMO_CODES_JSON has no default promo codes", () => {
  withPromoEnv({ NODE_ENV: "production" }, () => {
    assert.deepEqual(getPromoDefinitions(), []);
    assert.equal(validatePromoCode("DEVP_PACEREACH", "lite", "monthly").valid, false);
    assert.equal(validatePromoCode("DEVP_PACEREACH", "starter", "monthly").valid, false);
  });
});

test("development keeps the local DEVP_PACEREACH Lite promo", () => {
  withPromoEnv({ NODE_ENV: "development" }, () => {
    const validation = validatePromoCode("DEVP_PACEREACH", "lite", "monthly");
    assert.equal(validation.valid, true);
    assert.equal(validation.promo?.planId, "lite");
    assert.equal(validation.promo?.maxRedemptions, 26);
    assert.equal(validation.promo?.trialDays, 180);
    assert.equal(validatePromoCode("DEVP_PACEREACH", "starter", "monthly").valid, false);
  });
});

test("invalid promo does not alter payment pricing", () => {
  withPromoEnv({ NODE_ENV: "production", PROMO_CODES_JSON: "[]" }, () => {
    const pricing = resolvePaymentPricing({
      planId: "starter",
      billingCycle: "monthly",
      baseAmount: 1900,
      promoCode: "NOT_REAL"
    });
    assert.equal(pricing.amount, 1900);
    assert.equal(pricing.promoCode, null);
  });
});

test("explicitly configured production promo validates only for its plan and cycle", () => {
  const configuredPromo = JSON.stringify([
    {
      code: "BETA10",
      planId: "lite",
      billingCycle: "monthly",
      maxRedemptions: 10,
      trialDays: 7,
      isActive: true
    }
  ]);

  withPromoEnv({ NODE_ENV: "production", PROMO_CODES_JSON: configuredPromo }, () => {
    assert.equal(validatePromoCode("BETA10", "lite", "monthly").valid, true);
    assert.equal(validatePromoCode("BETA10", "starter", "monthly").valid, false);
    assert.equal(validatePromoCode("BETA10", "lite", "yearly").valid, false);
  });
});
