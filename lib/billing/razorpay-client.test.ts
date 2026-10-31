import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  verifyRazorpaySubscriptionSignature,
  verifyRazorpayOrderSignature,
  verifyRazorpayWebhookSignature
} from "@/lib/billing/razorpay-client";
import { resetRuntimeEnvForTests } from "@/lib/env";

const secret = "test_secret_abcdefghijklmnopqrstuvwxyz";

function withEnv(fn: () => void) {
  const prev = process.env.RAZORPAY_KEY_SECRET;
  process.env.RAZORPAY_KEY_SECRET = secret;
  try {
    fn();
  } finally {
    process.env.RAZORPAY_KEY_SECRET = prev;
  }
}

test("subscription signature verification uses payment_id|subscription_id", () => {
  withEnv(() => {
    const paymentId = "pay_123";
    const subscriptionId = "sub_123";
    const expected = crypto.createHmac("sha256", secret).update(`${paymentId}|${subscriptionId}`).digest("hex");
    assert.equal(
      verifyRazorpaySubscriptionSignature({
        paymentId,
        subscriptionId,
        signature: expected
      }),
      true
    );
  });
});

test("order-style signature never validates as subscription signature", () => {
  withEnv(() => {
    const paymentId = "pay_123";
    const orderId = "order_123";
    const subscriptionId = "sub_123";
    const orderPayloadSignature = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
    assert.equal(
      verifyRazorpaySubscriptionSignature({
        paymentId,
        subscriptionId,
        signature: orderPayloadSignature
      }),
      false
    );
  });
});

test("order signature verification works with correct payload", () => {
  withEnv(() => {
    const paymentId = "pay_123";
    const orderId = "order_123";
    const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
    assert.equal(
      verifyRazorpayOrderSignature({
        paymentId,
        orderId,
        signature: expected
      }),
      true
    );
  });
});

test("order signature verification fails with incorrect signature", () => {
  withEnv(() => {
    const paymentId = "pay_123";
    const orderId = "order_123";
    assert.equal(
      verifyRazorpayOrderSignature({
        paymentId,
        orderId,
        signature: "wrong_sig"
      }),
      false
    );
  });
});

test("order signature verification fails on prefix matching", () => {
  withEnv(() => {
    const paymentId = "pay_123";
    const orderId = "order_123";
    const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
    // expected signature is 64 hex chars, test with a prefix of it
    const prefix = expected.substring(0, 32);
    assert.equal(
      verifyRazorpayOrderSignature({
        paymentId,
        orderId,
        signature: prefix
      }),
      false
    );
  });
});

test("order signature verification fails with empty inputs", () => {
  withEnv(() => {
    assert.equal(
      verifyRazorpayOrderSignature({
        paymentId: "pay_123",
        orderId: "order_123",
        signature: ""
      }),
      false
    );
  });
});

test("webhook signature verification uses webhook secret and support roll-over", () => {
  const prevWebhook = process.env.RAZORPAY_WEBHOOK_SECRET;
  const prevWebhookPrev = process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;
  
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook_secret_primary";
  process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS = "webhook_secret_previous";
  resetRuntimeEnvForTests();

  try {
    const body = JSON.stringify({ event: "payment.captured" });
    const expectedPrimary = crypto.createHmac("sha256", "webhook_secret_primary").update(body).digest("hex");
    const expectedPrev = crypto.createHmac("sha256", "webhook_secret_previous").update(body).digest("hex");

    assert.equal(verifyRazorpayWebhookSignature(body, expectedPrimary), true);
    assert.equal(verifyRazorpayWebhookSignature(body, expectedPrev), true);
    assert.equal(verifyRazorpayWebhookSignature(body, "wrong_sig"), false);
    assert.equal(verifyRazorpayWebhookSignature(body, ""), false);
    assert.equal(verifyRazorpayWebhookSignature(body, expectedPrimary.substring(0, 32)), false);
  } finally {
    process.env.RAZORPAY_WEBHOOK_SECRET = prevWebhook;
    process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS = prevWebhookPrev;
    resetRuntimeEnvForTests();
  }
});

