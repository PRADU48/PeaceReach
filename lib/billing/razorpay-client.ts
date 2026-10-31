import crypto from "crypto";
import { getRuntimeEnv } from "@/lib/env";
import { appErrors } from "@/lib/error-core";
import { getMissingRazorpayCredentialEnvVars } from "@/lib/billing/providers/razorpay";

export type RazorpayOrderResponse = {
  id: string;
  entity: "order";
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt?: string | undefined;
  status: string;
  attempts: number;
  notes?: Record<string, string> | undefined;
  created_at: number;
};

export type RazorpaySubscriptionResponse = {
  id: string;
  entity: "subscription";
  plan_id: string;
  status: string;
  current_start?: number;
  current_end?: number;
  charge_at?: number;
  ended_at?: number | null;
  quantity?: number;
  notes?: Record<string, string> | undefined;
};

function buildAuthHeader() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw appErrors.billingProviderNotConfigured(getMissingRazorpayCredentialEnvVars());
  }
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

async function razorpayRequest<T>(path: string, init?: RequestInit) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: buildAuthHeader(),
      ...(init?.headers ?? {})
    }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Razorpay request failed: ${response.status} ${body}`);
  }

  return (await response.json()) as T;
}

export async function createRazorpayOrder(input: {
  amount: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
  paymentCapture?: boolean;
}) {
  return razorpayRequest<RazorpayOrderResponse>("/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amount,
      currency: input.currency,
      receipt: input.receipt,
      payment_capture: input.paymentCapture ?? 1,
      notes: input.notes,
      partial_payment: 0
    })
  });
}

export async function fetchRazorpayOrder(orderId: string) {
  return razorpayRequest<RazorpayOrderResponse>(`/orders/${orderId}`);
}

export async function fetchRazorpaySubscription(subscriptionId: string) {
  return razorpayRequest<RazorpaySubscriptionResponse>(`/subscriptions/${subscriptionId}`);
}

export async function updateRazorpaySubscription(input: {
  providerSubscriptionId: string;
  scheduleChangeAt: string;
}) {
  return razorpayRequest<RazorpaySubscriptionResponse>(`/subscriptions/${input.providerSubscriptionId}`, {
    method: "PATCH",
    body: JSON.stringify({
      schedule_change_at: input.scheduleChangeAt
    })
  });
}

export async function createRazorpaySubscription(input: {
  planId: string;
  totalCount: number;
  quantity?: number;
  customerNotify?: boolean;
  notes: Record<string, string>;
}) {
  return razorpayRequest<RazorpaySubscriptionResponse>("/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      plan_id: input.planId,
      total_count: input.totalCount,
      quantity: input.quantity ?? 1,
      customer_notify: input.customerNotify ?? 1,
      notes: input.notes
    })
  });
}

export async function cancelRazorpaySubscription(input: {
  providerSubscriptionId: string;
  cancelAtCycleEnd?: boolean;
}) {
  const query = input.cancelAtCycleEnd ? "?cancel_at_cycle_end=1" : "";
  return razorpayRequest<RazorpaySubscriptionResponse>(`/subscriptions/${input.providerSubscriptionId}/cancel${query}`, {
    method: "POST"
  });
}

import { timingSafeStringEqual } from "@/lib/security";

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string) {
  const env = getRuntimeEnv();
  const secrets = [env.RAZORPAY_WEBHOOK_SECRET, env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS].filter(
    (value): value is string => Boolean(value?.trim())
  );

  if (secrets.length === 0 || !signature?.trim()) {
    return false;
  }

  return secrets.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    return timingSafeStringEqual(expected, signature);
  });
}

export function verifyRazorpayOrderSignature(input: {
  paymentId: string;
  orderId: string;
  signature: string;
}) {
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!secret) throw appErrors.billingProviderNotConfigured(getMissingRazorpayCredentialEnvVars());
  if (!input.signature?.trim()) return false;
  const payload = `${input.orderId}|${input.paymentId}`;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return timingSafeStringEqual(expected, input.signature);
}

export function verifyRazorpaySubscriptionSignature(input: {
  paymentId: string;
  subscriptionId: string;
  signature: string;
}) {
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!secret) throw appErrors.billingProviderNotConfigured(getMissingRazorpayCredentialEnvVars());
  if (!input.signature?.trim()) return false;
  const payload = `${input.paymentId}|${input.subscriptionId}`;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return timingSafeStringEqual(expected, input.signature);
}

export function isBillingProviderConfigured() {
  const env = getRuntimeEnv();
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET);
}

export type RazorpayPlanResponse = {
  id: string;
  entity: "plan";
  interval: number;
  period: string;
  item: {
    id: string;
    active: boolean;
    name: string;
    description: string | null;
    amount: number;
    unit_amount: number;
    currency: string;
    type: string;
    created_at: number;
    updated_at: number;
  };
  notes?: Record<string, string> | undefined;
  created_at: number;
};

export async function createRazorpayPlan(input: {
  period: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  item: {
    name: string;
    amount: number;
    currency: string;
    description?: string;
  };
  notes?: Record<string, string>;
}) {
  return razorpayRequest<RazorpayPlanResponse>("/plans", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

