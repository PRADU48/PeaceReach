import { randomUUID } from "crypto";
import { dbClient } from "@/lib/drizzle-client";
import { pool } from "@/lib/db";
import {
  createRazorpaySubscription,
  verifyRazorpaySubscriptionSignature
} from "./razorpay-client";
import {
  assertRazorpayConfigured,
  getRazorpayKeyId
} from "./providers/razorpay";
import { PLANS, type PlanId } from "@/lib/plans";
import { 
  BILLING_ORDER_KINDS, 
  BILLING_ORDER_STATUSES, 
  SUBSCRIPTION_STATUSES
} from "./constants";
import { safeCaptureException, safeCaptureMessage } from "@/lib/sentry-safe";
import { FREE_TIER_LIMITS, getOperationalToggles, getWebhookIngressPolicy } from "@/lib/system-config";
import { logger } from "@/lib/logger";
import { acquireQueueWorkerLease, releaseQueueWorkerLease } from "@/lib/queue-ops";
import { resolveBillingEntitlement } from "./policy";

const WEBHOOK_QUEUE_WORKER_KEY = "billing-webhook-queue";
const WEBHOOK_MAX_ATTEMPTS = 8;
const LEGACY_LOCAL_ONLY_ERROR =
  "This subscription is legacy/local-only and cannot be modified automatically. Please contact support/admin.";

export function isProviderSubscriptionIdValid(providerSubscriptionId: string | null | undefined) {
  return typeof providerSubscriptionId === "string" && providerSubscriptionId.startsWith("sub_");
}

// mapPlanToRazorpayPlanId is now handled lazily by lib/billing/providers/razorpay.ts
// which throws a structured AppError(503) when plan IDs are not configured.
// This function is intentionally removed to prevent startup crashes.

function mapProviderSubscriptionStatus(status?: string) {
  switch ((status ?? "").toLowerCase()) {
    case "active":
      return SUBSCRIPTION_STATUSES.ACTIVE;
    case "cancelled":
    case "halted":
      return SUBSCRIPTION_STATUSES.CANCELLED;
    case "completed":
      return SUBSCRIPTION_STATUSES.EXPIRED;
    case "pending":
    case "created":
      return SUBSCRIPTION_STATUSES.PENDING;
    default:
      return SUBSCRIPTION_STATUSES.PAST_DUE;
  }
}

function getWebhookRetryDelayMinutes(attemptCount: number) {
  return Math.min(60, 5 * 2 ** Math.max(0, attemptCount - 1));
}

function isCriticalWebhookEvent(eventType: string) {
  return ["order.paid", "payment.failed", "payment.authorized", "payment.captured", "subscription.cancelled", "refund.processed"].includes(eventType);
}

export async function createSubscriptionCheckoutSession(input: {
  userId: string;
  userEmail: string;
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
  promoCode?: string;
}) {
  // Validate that Razorpay is configured before attempting checkout.
  // This throws AppError(503) with a safe JSON-serializable message if credentials are missing.
  assertRazorpayConfigured();

  const plan = PLANS.find((p) => p.id === input.planId);
  if (!plan) throw new Error("Invalid plan selected");

  const amount = input.billingCycle === "yearly" ? plan.price_yearly * 100 : plan.price_monthly * 100;
  const currency = "USD";
  const internalOrderId = `order_${randomUUID()}`;
  const subId = `sub_${randomUUID()}`;

  // Lazily resolve or auto-provision the Razorpay plan ID — throws AppError(503) if not configured
  const { getOrCreateRazorpayPlanId } = await import("./providers/razorpay");
  const providerPlanId = await getOrCreateRazorpayPlanId(input.planId);

  const rzpSubscription = await createRazorpaySubscription({
    planId: providerPlanId,
    totalCount: input.billingCycle === "yearly" ? 1 : 120,
    notes: {
      userId: input.userId,
      planId: input.planId,
      billingCycle: input.billingCycle,
      subscriptionId: subId,
      internalOrderId
    }
  });

  await dbClient.$transaction(async (client: any) => {
    await client.query(`
      INSERT INTO "BillingOrder" (
        id, "userId", "planId", "billingCycle", amount, currency, "providerSubscriptionId", "providerPlanId", status, kind, "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW()
      )
    `, [
      internalOrderId, 
      input.userId, 
      input.planId, 
      input.billingCycle, 
      amount, 
      currency, 
      rzpSubscription.id,
      providerPlanId,
      BILLING_ORDER_STATUSES.PENDING, 
      BILLING_ORDER_KINDS.SUBSCRIPTION_CREATE
    ]);

    await client.query(`
      INSERT INTO "BillingSubscription" (
        id, "userId", "currentPlanId", "billingCycle", "internalOrderId", "providerSubscriptionId", "providerPlanId", "providerStatus", "subscriptionMode", status, "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, 'provider_backed', $9, NOW(), NOW()
      )
    `, [
      subId, 
      input.userId, 
      input.planId, 
      input.billingCycle, 
      internalOrderId, 
      rzpSubscription.id,
      providerPlanId,
      rzpSubscription.status,
      SUBSCRIPTION_STATUSES.PENDING
    ]);
  });

  return {
    keyId: getRazorpayKeyId(),
    providerSubscriptionId: rzpSubscription.id,
    providerPlanId,
    amount,
    currency,
    internalOrderId,
    subscriptionId: subId
  };
}

export async function recordClientCheckoutConfirmation(input: {
  internalOrderId?: string;
  razorpaySubscriptionId: string;
  providerPaymentId: string;
  signature: string;
  userId: string;
}) {
  const isValid = verifyRazorpaySubscriptionSignature({
    subscriptionId: input.razorpaySubscriptionId,
    paymentId: input.providerPaymentId,
    signature: input.signature
  });

  if (!isValid) {
    // Part 7: Never log the actual signature to Sentry
    safeCaptureMessage("Invalid payment signature during verify", {
      extra: {
        razorpaySubscriptionId: input.razorpaySubscriptionId,
        userId: input.userId,
        // signature intentionally omitted
      }
    });
    throw new Error("Invalid payment signature");
  }

  const existing = await dbClient.$queryRaw`SELECT id FROM "BillingPayment" WHERE "providerPaymentId" = ${input.providerPaymentId} LIMIT 1`;
  if (existing && existing.length > 0) {
    return {
      state: "processing",
      internalOrderId: input.internalOrderId ?? null,
      razorpaySubscriptionId: input.razorpaySubscriptionId
    };
  }

  const subRows = await dbClient.$queryRaw`
    SELECT id, "internalOrderId", status, "providerSubscriptionId"
    FROM "BillingSubscription"
    WHERE "providerSubscriptionId" = ${input.razorpaySubscriptionId} AND "userId" = ${input.userId}
    LIMIT 1
  `;
  const sub = subRows?.[0] as any;
  if (!sub) throw new Error("Subscription not found for verification");

  await dbClient.$transaction(async (client: any) => {
    const lockRes = await client.query(
      `SELECT id, status, "currentPlanId", "billingCycle", "internalOrderId" FROM "BillingSubscription" WHERE id = $1 FOR UPDATE`,
      [sub.id]
    );
    const locked = lockRes.rows[0];
    if (!locked) throw new Error("Subscription disappeared during verification");
    const { applySubscriptionTransition } = await import("./state-machine");
    if (locked.status !== SUBSCRIPTION_STATUSES.ACTIVE) {
      await applySubscriptionTransition(client, locked.id, locked.status, SUBSCRIPTION_STATUSES.ACTIVE, "client_verify_subscription");
    }

    const durationStr = locked.billingCycle === "yearly" ? "1 year" : "1 month";
    await client.query(
      `UPDATE "BillingSubscription"
       SET "currentPeriodStart" = COALESCE("currentPeriodStart", NOW()),
           "currentPeriodEnd" = COALESCE("currentPeriodEnd", NOW() + INTERVAL '${durationStr}'),
           "renewalDate" = COALESCE("renewalDate", NOW() + INTERVAL '${durationStr}'),
           "providerStatus" = 'active',
           "updatedAt" = NOW()
       WHERE id = $1`,
      [locked.id]
    );
    await client.query(
      `UPDATE "BillingOrder" SET status = 'ACTIVE', "updatedAt" = NOW() WHERE id = $1`,
      [locked.internalOrderId]
    );
    await client.query(
      `INSERT INTO "BillingPayment" (
        id, "subscriptionId", "internalOrderId", "providerPaymentId", amount, currency, status, method, "createdAt", "updatedAt"
      ) VALUES ($1, $2, $3, $4, 0, 'USD', 'CAPTURED', 'razorpay_checkout', NOW(), NOW())
      ON CONFLICT ("providerPaymentId") DO NOTHING`,
      [`pay_${randomUUID()}`, locked.id, locked.internalOrderId, input.providerPaymentId]
    );
    await client.query(
      `UPDATE "User"
       SET "currentPlanId" = $1, "subscriptionStatus" = 'ACTIVE', "updatedAt" = NOW()
       WHERE id = $2`,
      [locked.currentPlanId, input.userId]
    );
  }, { isolationLevel: "Serializable" });

  return {
    state: "processing",
    internalOrderId: input.internalOrderId ?? sub.internalOrderId,
    razorpaySubscriptionId: input.razorpaySubscriptionId
  };
}

export async function enqueueWebhookEvent(input: {
  rawBody: string;
  signature: string;
  requestId?: string;
}) {
  const { verifyRazorpayWebhookSignature } = await import("./razorpay-client");
  if (!verifyRazorpayWebhookSignature(input.rawBody, input.signature)) {
    throw new Error("Invalid webhook signature");
  }

  const payload = JSON.parse(input.rawBody);
  const providerEventId = payload.id ?? `evt_${randomUUID()}`;
  const eventType = payload.event ?? "unknown";
  const ingressPolicy = await getWebhookIngressPolicy(isCriticalWebhookEvent(eventType));

  if (!ingressPolicy.allowed) {
    logger.warn("queue.webhook_enqueue_rejected", {
      eventType,
      webhookBacklog: ingressPolicy.snapshot.webhookBacklog,
      reason: ingressPolicy.reason
    });
    throw new Error(
      ingressPolicy.reason === "critical_payment_events_only"
        ? "Webhook queue is overloaded. Only critical payment events are accepted temporarily."
        : "Webhook queue unavailable while the database is unhealthy."
    );
  }
  
  const eventId = `wh_evt_${randomUUID()}`;
  const idempotencyKey = `wh_rzp_${providerEventId}`;
  let persistedEventId = eventId;

  // Insert into DB if not exists
  // Part 7: Store payload as parsed JSON, never store raw signature body
  await dbClient.$transaction(async (client: any) => {
    const res = await client.query(`
      INSERT INTO "BillingWebhookEvent" (
        id, provider, "eventType", "providerEventId", "idempotencyKey", 
        "requestId", payload, "receivedAt", "updatedAt"
      ) VALUES (
        $1, 'razorpay', $2, $3, $4,
        $5, $6::jsonb, NOW(), NOW()
      ) ON CONFLICT ("idempotencyKey") DO NOTHING RETURNING id
    `, [eventId, eventType, providerEventId, idempotencyKey, input.requestId || null, JSON.stringify(payload)]);
    
    if (res.rows && res.rows.length > 0) {
      persistedEventId = res.rows[0].id;
      await client.query(`
        INSERT INTO "WebhookProcessingState" (
          id, "eventId", status, "attemptCount", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, 'PENDING', 0, NOW(), NOW()
        )
      `, [`wps_${randomUUID()}`, eventId]);
    } else {
      const existing = await client.query(
        `SELECT id FROM "BillingWebhookEvent" WHERE "idempotencyKey" = $1 LIMIT 1`,
        [idempotencyKey]
      ) as { rows: Array<{ id: string }> };
      persistedEventId = existing.rows[0]?.id ?? eventId;
    }
  });

  return {
    eventId: persistedEventId,
    idempotencyKey,
    eventType
  };
}

export async function processWebhookQueue(opts?: { limit?: number }) {
  const { applySubscriptionTransition } = await import("./state-machine");
  const requestedLimit = opts?.limit ?? FREE_TIER_LIMITS.WEBHOOK_PUMP_LIMIT;
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
    throw new Error("WEBHOOK_PUMP_LIMIT must be an integer between 1 and 100");
  }
  const limit = requestedLimit;
  const toggles = await getOperationalToggles();
  if (toggles.queueProcessingPaused) {
    return { processed: 0, skipped: "queue_paused" as const };
  }
  let processed = 0;
  const lease = await acquireQueueWorkerLease({
    workerKey: WEBHOOK_QUEUE_WORKER_KEY,
    ttlMs: 60_000,
    metadata: { limit }
  });

  if (!lease.acquired) {
    logger.warn("queue.webhook_pump_skipped", {
      reason: "lease_locked",
      limit
    });
    return { processed: 0, skipped: "lease_locked" as const };
  }

  try {
    const states = await dbClient.$queryRaw`
      UPDATE "WebhookProcessingState"
      SET status = 'CLAIMED', 
          "lockedAt" = NOW(),
          "attemptCount" = "attemptCount" + 1
      WHERE id IN (
          SELECT id
          FROM "WebhookProcessingState"
          WHERE (status IN ('PENDING', 'FAILED') AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW()))
             OR (status = 'CLAIMED' AND "lockedAt" < NOW() - INTERVAL '5 minutes')
          ORDER BY "createdAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
      )
      RETURNING *;
    `;

    const statesArray = Array.isArray(states) ? states : [];
    if (statesArray.length === 0) return { processed: 0 };
  
    const eventIds = statesArray.map(s => s.eventId);
    const placeholders = eventIds.map((_, i) => `$${i + 1}`).join(',');
    const eventsResult = await dbClient.$queryRaw(
      `SELECT * FROM "BillingWebhookEvent" WHERE id IN (${placeholders})`,
      ...eventIds
    );
    const events = Array.isArray(eventsResult) ? eventsResult : [];

    for (const state of statesArray) {
      const evt = events.find((e: any) => e.id === state.eventId);
      if (!evt) continue;

      try {
        const payload = evt.payload;
        const type = evt.eventType;
      
        const MAX_RETRIES = 3;
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
          try {
            await dbClient.$transaction(async (client: any) => {
                // Part 9: Use SERIALIZABLE isolation for subscription activation

                if (type === "subscription.activated" || type === "subscription.charged" || type === "subscription.completed" || type === "subscription.cancelled" || type === "subscription.paused" || type === "subscription.resumed") {
                  const subEntity = payload?.payload?.subscription?.entity;
                  const providerSubscriptionId = subEntity?.id;
                  if (providerSubscriptionId) {
                    const localSubRes = await client.query(
                      `SELECT id, status FROM "BillingSubscription" WHERE "providerSubscriptionId" = $1 FOR UPDATE`,
                      [providerSubscriptionId]
                    );
                    const localSub = localSubRes.rows[0];
                    if (localSub) {
                      const nextStatus =
                        type === "subscription.cancelled" ? "CANCELLED" :
                        type === "subscription.completed" ? "EXPIRED" :
                        type === "subscription.paused" ? "PAST_DUE" :
                        (type === "subscription.activated" || type === "subscription.resumed" || type === "subscription.charged") ? "ACTIVE" :
                        null;
                      if (nextStatus && nextStatus !== localSub.status) {
                        await applySubscriptionTransition(client, localSub.id, localSub.status, nextStatus, `webhook_${type}`);
                      }
                      await client.query(
                        `UPDATE "BillingSubscription"
                         SET "providerStatus" = $2,
                             "currentPeriodStart" = COALESCE(to_timestamp($3), "currentPeriodStart"),
                             "currentPeriodEnd" = COALESCE(to_timestamp($4), "currentPeriodEnd"),
                             "updatedAt" = NOW()
                         WHERE id = $1`,
                        [
                          localSub.id,
                          subEntity.status ?? null,
                          subEntity.current_start ?? null,
                          subEntity.current_end ?? null
                        ]
                      );
                    } else {
                      safeCaptureMessage("Webhook subscription event for unknown providerSubscriptionId", {
                        level: "warning",
                        extra: { providerSubscriptionId, eventType: type }
                      });
                    }
                  }
                } else if (type === "order.paid") {
                  const orderEntity = payload.payload.order.entity;
                  const paymentEntity = payload.payload.payment?.entity || orderEntity;
                  const notes = orderEntity.notes || {};
                
                if (notes.internalOrderId && notes.subscriptionId) {
                  const existingOrderRes = await client.query(`SELECT status, amount, currency, "planId" FROM "BillingOrder" WHERE id = $1 FOR UPDATE`, [notes.internalOrderId]);
                  if (!existingOrderRes.rows[0]) throw new Error(`Order ${notes.internalOrderId} not found for webhook processing`);
                  const orderRow = existingOrderRes.rows[0];
                  const orderStatus = orderRow.status;
                  
                  // Part 2 FIX: If order already ACTIVE, mark processing state APPLIED and return.
                  // DO NOT early-return without status update — that causes infinite reclaim loop.
                  if (orderStatus === 'ACTIVE') {
                    await client.query(`
                      UPDATE "WebhookProcessingState" 
                      SET status = 'APPLIED', "updatedAt" = NOW() 
                      WHERE id = $1
                    `, [state.id]);
                    return; // Safe to return — APPLIED is written
                  }

                  // Part 6: Amount & currency validation against internal BillingOrder
                  const webhookAmount = orderEntity.amount;
                  const webhookCurrency = (orderEntity.currency || "").toUpperCase();
                  const expectedAmount = orderRow.amount;
                  const expectedCurrency = (orderRow.currency || "").toUpperCase();

                  if (webhookAmount !== expectedAmount || webhookCurrency !== expectedCurrency) {
                    safeCaptureMessage("CRITICAL: Webhook amount/currency mismatch with internal order", {
                      level: "fatal",
                      extra: {
                        internalOrderId: notes.internalOrderId,
                        webhookAmount,
                        webhookCurrency,
                        expectedAmount,
                        expectedCurrency,
                      }
                    });
                    // Mark order FAILED — do NOT activate
                    await client.query(
                      `UPDATE "BillingOrder" SET status = 'FAILED', "updatedAt" = NOW() WHERE id = $1`,
                      [notes.internalOrderId]
                    );
                    await client.query(`
                      UPDATE "WebhookProcessingState" 
                      SET status = 'APPLIED', "updatedAt" = NOW() 
                      WHERE id = $1
                    `, [state.id]);
                    return;
                  }

                  const existingSubRes = await client.query(`SELECT status FROM "BillingSubscription" WHERE id = $1 FOR UPDATE`, [notes.subscriptionId]);
                  if (existingSubRes.rows[0]) {
                     const subStatus = existingSubRes.rows[0].status;
                     if (subStatus !== 'ACTIVE') {
                       await applySubscriptionTransition(client, notes.subscriptionId, subStatus, 'ACTIVE', 'webhook_order_paid');
                     }
                  }

                  await client.query(`UPDATE "BillingOrder" SET status = 'ACTIVE', "updatedAt" = NOW() WHERE id = $1`, [notes.internalOrderId]);
                  
                  const isYearly = notes.billingCycle === 'yearly';
                  const durationStr = isYearly ? '1 year' : '1 month';
                  
                  await client.query(`
                    UPDATE "BillingSubscription" 
                    SET "currentPeriodStart" = NOW(), "currentPeriodEnd" = NOW() + INTERVAL '${durationStr}', "renewalDate" = NOW() + INTERVAL '${durationStr}', "updatedAt" = NOW()
                    WHERE id = $1
                  `, [notes.subscriptionId]);

                  await client.query(`
                    UPDATE "User" 
                    SET "currentPlanId" = $1, "subscriptionStatus" = 'ACTIVE', "subscriptionExpiresAt" = NOW() + INTERVAL '${durationStr}'
                    WHERE id = $2
                  `, [notes.planId, notes.userId]);
                  
                  const paymentId = `pay_${randomUUID()}`;
                  await client.query(`
                    INSERT INTO "BillingPayment" (
                      id, "subscriptionId", "internalOrderId", "providerPaymentId", 
                      amount, currency, status, method, "createdAt", "updatedAt"
                    ) VALUES (
                      $1, $2, $3, $4, $5, $6, 'CAPTURED', $7, NOW(), NOW()
                    ) ON CONFLICT ("providerPaymentId") DO NOTHING
                  `, [
                    paymentId, notes.subscriptionId, notes.internalOrderId, paymentEntity.id || randomUUID(), 
                    paymentEntity.amount || orderEntity.amount, paymentEntity.currency || orderEntity.currency, paymentEntity.method || 'card'
                  ]);
                  
                  const invoiceId = `inv_${randomUUID()}`;
                  await client.query(`
                    INSERT INTO "BillingInvoice" (
                      id, "subscriptionId", "internalOrderId", "providerPaymentId",
                      "amountDue", "amountPaid", currency, status, "billingReason",
                      "dueAt", "paidAt", "attemptCount", "createdAt", "updatedAt"
                    ) VALUES (
                      $1, $2, $3, $4, $5, $6, $7, 'PAID', 'subscription_create', 
                      NOW(), NOW(), 1, NOW(), NOW()
                    ) ON CONFLICT ("providerPaymentId") DO NOTHING
                  `, [
                    invoiceId, notes.subscriptionId, notes.internalOrderId, paymentEntity.id || randomUUID(),
                    orderEntity.amount, paymentEntity.amount || orderEntity.amount, orderEntity.currency
                  ]);
                }
                } else if (type === "payment.failed" || type === "invoice.payment_failed") {
                  const paymentEntity = payload.payload.payment.entity;
                  const notes = paymentEntity.notes || {};
                  if (notes.internalOrderId) {
                    await client.query(`UPDATE "BillingOrder" SET status = 'FAILED', "updatedAt" = NOW() WHERE id = $1 AND status = 'PENDING'`, [notes.internalOrderId]);
                    
                    if (notes.subscriptionId && notes.isRenewal) {
                        const existingSubRes = await client.query(`SELECT status FROM "BillingSubscription" WHERE id = $1 FOR UPDATE`, [notes.subscriptionId]);
                        if (existingSubRes.rows[0]) {
                           const subStatus = existingSubRes.rows[0].status;
                           if (subStatus === 'ACTIVE') {
                             await applySubscriptionTransition(client, notes.subscriptionId, subStatus, 'PAST_DUE', 'webhook_payment_failed');
                           }
                        }
                    }
                  } else if (paymentEntity.subscription_id) {
                    const localSubRes = await client.query(
                      `SELECT id, status FROM "BillingSubscription" WHERE "providerSubscriptionId" = $1 FOR UPDATE`,
                      [paymentEntity.subscription_id]
                    );
                    const localSub = localSubRes.rows[0];
                    if (localSub && localSub.status === "ACTIVE") {
                      await applySubscriptionTransition(client, localSub.id, localSub.status, "PAST_DUE", "webhook_payment_failed");
                    }
                  }
                } else if (type === "subscription.cancelled") {
                  const subEntity = payload.payload.subscription.entity;
                  const notes = subEntity.notes || {};
                  if (notes.subscriptionId) {
                    const existingSubRes = await client.query(`SELECT status FROM "BillingSubscription" WHERE id = $1 FOR UPDATE`, [notes.subscriptionId]);
                    if (existingSubRes.rows[0]) {
                       const subStatus = existingSubRes.rows[0].status;
                       if (subStatus !== 'CANCELLED') {
                         await applySubscriptionTransition(client, notes.subscriptionId, subStatus, 'CANCELLED', 'webhook_subscription_cancelled');
                       }
                    }
                  }
                } else if (type === "payment.authorized" || type === "payment.captured" || type === "invoice.paid") {
                  const paymentEntity = payload?.payload?.payment?.entity;
                  const providerPaymentId = paymentEntity?.id;
                  const providerSubscriptionId = paymentEntity?.subscription_id;
                  if (providerPaymentId && providerSubscriptionId) {
                    const localSubRes = await client.query(
                      `SELECT id, "internalOrderId" FROM "BillingSubscription" WHERE "providerSubscriptionId" = $1 LIMIT 1`,
                      [providerSubscriptionId]
                    );
                    const localSub = localSubRes.rows[0];
                    if (localSub) {
                      await client.query(
                        `INSERT INTO "BillingPayment" (
                          id, "subscriptionId", "internalOrderId", "providerPaymentId", "providerOrderId", amount, currency, status, method, "createdAt", "updatedAt"
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
                        ON CONFLICT ("providerPaymentId") DO NOTHING`,
                        [
                          `pay_${randomUUID()}`,
                          localSub.id,
                          localSub.internalOrderId,
                          providerPaymentId,
                          paymentEntity?.order_id ?? null,
                          paymentEntity?.amount ?? 0,
                          paymentEntity?.currency ?? "USD",
                          type === "payment.authorized" ? "AUTHORIZED" : "CAPTURED",
                          paymentEntity?.method ?? "razorpay"
                        ]
                      );
                    } else {
                      safeCaptureMessage("Webhook payment event could not link to local subscription", {
                        level: "warning",
                        extra: { providerSubscriptionId, providerPaymentId, eventType: type }
                      });
                    }
                  }
                } else if (type === "refund.processed") {
                  const refundEntity = payload.payload.refund.entity;
                  const paymentId = refundEntity.payment_id;
                  if (paymentId) {
                    await client.query(`UPDATE "BillingPayment" SET status = 'REFUNDED', "updatedAt" = NOW() WHERE "providerPaymentId" = $1`, [paymentId]);
                  }
                }

                // Always mark APPLIED at end of successful processing
                await client.query(`
                  UPDATE "WebhookProcessingState" 
                  SET status = 'APPLIED', "updatedAt" = NOW() 
                  WHERE id = $1
                `, [state.id]);
              }, { isolationLevel: "Serializable" });
            break; // success, break retry loop
          } catch (e: any) {
            if (e.code === '40001' && attempt < MAX_RETRIES) {
              logger.info("webhook.serialization_retry", { eventId: evt.id, attempt });
              continue;
            }
            throw e;
          }
        }
      
        processed++;
      } catch (err: any) {
        safeCaptureException(err, {
          extra: {
            stateId: state.id,
            eventType: evt?.eventType,
            attemptCount: state.attemptCount,
          },
        });
        const nextStatus = state.attemptCount >= WEBHOOK_MAX_ATTEMPTS ? 'DEAD' : 'FAILED';
        const delayMinutes = getWebhookRetryDelayMinutes(state.attemptCount);
        await dbClient.$queryRaw(
          `UPDATE "WebhookProcessingState" 
           SET status = $1,
               "nextAttemptAt" = NOW() + ($2::text || ' minutes')::interval,
               "updatedAt" = NOW() 
           WHERE id = $3`,
          nextStatus, String(delayMinutes), state.id
        );
      }
    }

    return { processed };
  } finally {
    await releaseQueueWorkerLease(WEBHOOK_QUEUE_WORKER_KEY, lease.holderId);
  }
}

export async function cleanupWebhookQueue(opts?: { retentionDays?: number }) {
  const retentionDays = opts?.retentionDays ?? 7;
  const deleted = await pool.query<{ count: string }>(
    `WITH deleted_events AS (
       DELETE FROM "BillingWebhookEvent"
       WHERE id IN (
         SELECT evt.id
         FROM "BillingWebhookEvent" evt
         INNER JOIN "WebhookProcessingState" state ON state."eventId" = evt.id
         WHERE state.status IN ('APPLIED', 'DEAD')
           AND evt."receivedAt" < NOW() - ($1::text || ' days')::interval
       )
       RETURNING id
     )
     SELECT COUNT(*)::text AS count FROM deleted_events`,
    [String(retentionDays)]
  );

  return Number(deleted.rows[0]?.count ?? 0);
}

export async function changeSubscriptionPlan(input: {
  userId: string;
  targetPlanId: string;
  billingCycle: string;
  requestId?: string;
}) {
  const res = await dbClient.$queryRaw`
    SELECT "providerSubscriptionId", "currentPlanId", "billingCycle" 
    FROM "BillingSubscription" 
    WHERE "userId" = ${input.userId} AND status = 'ACTIVE' LIMIT 1
  `;
  const sub: any = res[0];
  
  if (!sub) {
    throw new Error("No active subscription found to change.");
  }
  if (!isProviderSubscriptionIdValid(sub.providerSubscriptionId)) {
    throw new Error(LEGACY_LOCAL_ONLY_ERROR);
  }

  const isUpgrade = sub.currentPlanId !== input.targetPlanId;
  if (!isUpgrade) {
    return {
      kind: BILLING_ORDER_KINDS.SUBSCRIPTION_UPGRADE,
      state: "noop",
      message: "Target plan already active."
    };
  }
  return {
    kind: isUpgrade ? BILLING_ORDER_KINDS.SUBSCRIPTION_UPGRADE : BILLING_ORDER_KINDS.SUBSCRIPTION_DOWNGRADE,
    state: "checkout_required",
    targetPlanId: input.targetPlanId,
    billingCycle: input.billingCycle,
    checkoutUrl: `/pricing?plan=${input.targetPlanId}&billing=${input.billingCycle}`
  };
}

export async function cancelProviderBackedSubscription(input: {
  userId: string;
  cancelAtCycleEnd?: boolean;
}) {
  const { cancelRazorpaySubscription } = await import("./razorpay-client");
  const rows = await dbClient.$queryRaw`
    SELECT id, status, "providerSubscriptionId"
    FROM "BillingSubscription"
    WHERE "userId" = ${input.userId}
      AND status IN ('ACTIVE', 'PAST_DUE', 'PENDING')
    ORDER BY "updatedAt" DESC
    LIMIT 1
  `;

  const sub = rows?.[0] as any;
  if (!sub) {
    throw new Error("No cancellable subscription found.");
  }
  if (!isProviderSubscriptionIdValid(sub.providerSubscriptionId)) {
    throw new Error(LEGACY_LOCAL_ONLY_ERROR);
  }
  if (sub.status === "CANCELLED") {
    return { state: "already_cancelled", providerSubscriptionId: sub.providerSubscriptionId };
  }

  const providerResult = await cancelRazorpaySubscription({
    providerSubscriptionId: sub.providerSubscriptionId,
    cancelAtCycleEnd: input.cancelAtCycleEnd ?? false
  });
  const cancelAtCycleEnd = input.cancelAtCycleEnd ?? false;
  const providerStatus = (providerResult.status ?? "").toLowerCase();
  const nextStatus = providerStatus === "cancelled" || !cancelAtCycleEnd ? "CANCELLED" : sub.status;

  await dbClient.$transaction(async (client: any) => {
      await client.query(
        `UPDATE "BillingSubscription"
         SET status = $2,
             "providerStatus" = $3,
             "cancelAtPeriodEnd" = $4,
             "cancelRequestedAt" = NOW(),
             "cancelEffectiveAt" = CASE
               WHEN $2 = 'CANCELLED' THEN NOW()
               WHEN $4 = true THEN COALESCE("currentPeriodEnd", "cancelEffectiveAt")
               ELSE "cancelEffectiveAt"
             END,
             "cancelledAt" = CASE WHEN $2 = 'CANCELLED' THEN NOW() ELSE "cancelledAt" END,
             "updatedAt" = NOW()
         WHERE id = $1`,
        [sub.id, nextStatus, providerResult.status ?? null, cancelAtCycleEnd]
      );

      await client.query(
        `INSERT INTO "AdminAuditLog" (
           id, "actorUserId", action, "entityType", "entityId", metadata, "createdAt"
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())`,
        [
          `audit_${randomUUID()}`,
          input.userId,
          "billing.subscription.cancel.requested",
          "billing_subscription",
          sub.id,
          JSON.stringify({
            providerSubscriptionId: sub.providerSubscriptionId,
            cancelAtCycleEnd,
            providerStatus: providerResult.status ?? null
          })
        ]
      );
  });

  return {
    state: nextStatus === "CANCELLED" ? "cancelled" : "cancel_pending",
    providerSubscriptionId: sub.providerSubscriptionId
  };
}

export async function runBillingReconciliation(opts?: { limit?: number }) {
  const { fetchRazorpaySubscription } = await import("./razorpay-client");
  const limit = opts?.limit ?? 50;
  const subs = await dbClient.$queryRaw`
    SELECT id, "providerSubscriptionId", status, "providerPlanId", "currentPeriodEnd", "cancelAtPeriodEnd", "currentPlanId", "subscriptionMode", "manualEntitlementExpiresAt", "cancelEffectiveAt"
    FROM "BillingSubscription"
    WHERE "providerSubscriptionId" IS NOT NULL
      AND status IN ('ACTIVE', 'PENDING', 'PAST_DUE')
    ORDER BY "updatedAt" ASC
    LIMIT ${limit}
  `;
  const legacySubs = await dbClient.$queryRaw`
    SELECT id, status, "currentPlanId", "subscriptionMode", "manualEntitlementExpiresAt"
    FROM "BillingSubscription"
    WHERE ("providerSubscriptionId" IS NULL OR "subscriptionMode" IN ('legacy_local_only', 'manual_prepaid'))
      AND "currentPlanId" IS NOT NULL
      AND status IN ('ACTIVE', 'PENDING', 'PAST_DUE')
    ORDER BY "updatedAt" ASC
    LIMIT ${limit}
  `;
  
  let scanned = 0;
  let repaired = 0;
  const failures: Array<{ subscriptionId: string; reason: string }> = [];
  const invalidProviderId: Array<{ subscriptionId: string; providerSubscriptionId: string | null; severity: "error"; recommendation: string }> = [];
  const statusMismatches: Array<{ subscriptionId: string; localStatus: string; providerStatus: string; severity: "repair_required" }> = [];
  const entitlementRisks: Array<{ subscriptionId: string; severity: "warning" | "repair_required"; reason: string }> = [];
  
  for (const sub of subs) {
    try {
      scanned++;
      if (!isProviderSubscriptionIdValid(sub.providerSubscriptionId)) {
        invalidProviderId.push({
          subscriptionId: sub.id,
          providerSubscriptionId: sub.providerSubscriptionId ?? null,
          severity: "error",
          recommendation: "Invalid provider subscription id format. Verify and repair manually."
        });
        continue;
      }
      const rzpSub = await fetchRazorpaySubscription(sub.providerSubscriptionId);
      const mappedStatus = mapProviderSubscriptionStatus(rzpSub.status);
      const entitlement = resolveBillingEntitlement({
        subscriptionStatus: mappedStatus,
        subscriptionMode: sub.subscriptionMode ?? "provider_backed",
        currentPlanId: sub.currentPlanId,
        currentPeriodEnd: rzpSub.current_end ? new Date(rzpSub.current_end * 1000) : sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        cancelEffectiveAt: sub.cancelEffectiveAt,
        manualEntitlementExpiresAt: sub.manualEntitlementExpiresAt
      });
      if (!entitlement.entitled && mappedStatus === SUBSCRIPTION_STATUSES.ACTIVE) {
        entitlementRisks.push({
          subscriptionId: sub.id,
          severity: "warning",
          reason: "Provider status active but entitlement resolver denied access."
        });
      }
      if (mappedStatus) {
          await dbClient.$transaction(async (client: any) => {
                const { applySubscriptionTransition } = await import("./state-machine");
               
               const currentSubRes = await client.query(`SELECT status FROM "BillingSubscription" WHERE id = $1 FOR UPDATE`, [sub.id]);
               if (!currentSubRes.rows[0]) return;
               
               const freshStatus = currentSubRes.rows[0].status;
               const expectedStatus = mappedStatus;
               
               if (expectedStatus !== freshStatus) {
                 statusMismatches.push({
                   subscriptionId: sub.id,
                   localStatus: freshStatus,
                   providerStatus: rzpSub.status ?? "unknown",
                   severity: "repair_required"
                 });
                 safeCaptureMessage(`Reconciling subscription ${sub.id} from ${freshStatus} to ${expectedStatus}`);
                 await applySubscriptionTransition(client, sub.id, freshStatus, expectedStatus, 'reconciliation');
                 repaired++;
               }
               await client.query(
                 `UPDATE "BillingSubscription"
                  SET "providerStatus" = $2,
                      "providerPlanId" = COALESCE($3, "providerPlanId"),
                      "currentPeriodStart" = COALESCE(to_timestamp($4), "currentPeriodStart"),
                      "currentPeriodEnd" = COALESCE(to_timestamp($5), "currentPeriodEnd"),
                      "updatedAt" = NOW()
                  WHERE id = $1`,
                 [sub.id, rzpSub.status ?? null, rzpSub.plan_id ?? null, rzpSub.current_start ?? null, rzpSub.current_end ?? null]
                );
             }, { isolationLevel: "Serializable" });
      }
    } catch (e: any) {
      failures.push({ subscriptionId: sub.id, reason: e?.message ?? "provider_fetch_failed" });
    }
  }
  
  return {
    scanned,
    repaired,
    skipped: false,
    providerBackedCount: subs.length,
    legacyLocalOnlyCount: legacySubs.length,
    legacyLocalOnly: legacySubs,
    invalidProviderSubscriptionIdCount: invalidProviderId.length,
    invalidProviderSubscriptionIds: invalidProviderId,
    statusMismatchCount: statusMismatches.length,
    statusMismatches,
    entitlementRiskCount: entitlementRisks.length,
    entitlementRisks,
    failures
  };
}

export async function listBillingConsistencyIssues() {
  const issues: any[] = [];
  
  const orphanedUsers = await pool.query(`
    SELECT u.id, u.email 
    FROM "User" u
    LEFT JOIN "BillingSubscription" bs ON bs."userId" = u.id AND bs.status = 'ACTIVE'
    WHERE u."subscriptionStatus" = 'ACTIVE' AND bs.id IS NULL
  `);
  
  for (const row of orphanedUsers.rows) {
    issues.push({
      type: "ORPHANED_ACTIVE_USER",
      userId: row.id,
      message: `User ${row.email} has ACTIVE status but no active BillingSubscription.`
    });
  }

  const missingProviderId = await pool.query(`
    SELECT id, "userId", "currentPlanId"
    FROM "BillingSubscription"
    WHERE status = 'ACTIVE' AND "currentPlanId" IS NOT NULL AND "providerSubscriptionId" IS NULL
  `);

  for (const row of missingProviderId.rows) {
    issues.push({
      type: "MISSING_PROVIDER_ID",
      subscriptionId: row.id,
      userId: row.userId,
      message: `Active subscription ${row.id} for plan ${row.currentPlanId} is missing providerSubscriptionId.`
    });
  }

  const expiredManual = await pool.query(`
    SELECT id, "userId", "currentPlanId"
    FROM "BillingSubscription"
    WHERE "subscriptionMode" IN ('legacy_local_only', 'manual_prepaid')
      AND ("manualEntitlementExpiresAt" IS NULL OR "manualEntitlementExpiresAt" <= NOW())
      AND "currentPlanId" IS NOT NULL
  `);
  for (const row of expiredManual.rows) {
    issues.push({
      type: "MANUAL_ENTITLEMENT_EXPIRED",
      subscriptionId: row.id,
      userId: row.userId,
      message: `Manual/legacy entitlement expired or missing for subscription ${row.id}.`
    });
  }

  return issues;
}

export async function adminAttachProviderSubscription(input: {
  actorUserId: string;
  localSubscriptionId: string;
  providerSubscriptionId: string;
}) {
  if (!isProviderSubscriptionIdValid(input.providerSubscriptionId)) {
    throw new Error("providerSubscriptionId must start with sub_");
  }
  const existing = await pool.query(
    `SELECT id FROM "BillingSubscription" WHERE "providerSubscriptionId" = $1 AND id <> $2 LIMIT 1`,
    [input.providerSubscriptionId, input.localSubscriptionId]
  );
  if (existing.rows[0]) {
    throw new Error("providerSubscriptionId is already attached to another subscription");
  }
  const { fetchRazorpaySubscription } = await import("./razorpay-client");
  await fetchRazorpaySubscription(input.providerSubscriptionId);
  await pool.query(
    `UPDATE "BillingSubscription"
     SET "providerSubscriptionId" = $2,
         "subscriptionMode" = 'provider_backed',
         "updatedAt" = NOW()
     WHERE id = $1`,
    [input.localSubscriptionId, input.providerSubscriptionId]
  );
  await pool.query(
    `INSERT INTO "AdminAuditLog" (id, "actorUserId", action, "entityType", "entityId", metadata, "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())`,
    [`audit_${randomUUID()}`, input.actorUserId, "billing.repair.attach_provider_subscription", "billing_subscription", input.localSubscriptionId, JSON.stringify({ providerSubscriptionId: input.providerSubscriptionId })]
  );
  return { ok: true as const };
}

export async function adminMarkManualPrepaid(input: {
  actorUserId: string;
  localSubscriptionId: string;
  manualEntitlementExpiresAt: string;
}) {
  const expiry = new Date(input.manualEntitlementExpiresAt);
  if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
    throw new Error("manualEntitlementExpiresAt must be a valid future ISO timestamp");
  }
  await pool.query(
    `UPDATE "BillingSubscription"
     SET "subscriptionMode" = 'manual_prepaid',
         "manualEntitlementExpiresAt" = $2::timestamptz,
         "updatedAt" = NOW()
     WHERE id = $1`,
    [input.localSubscriptionId, input.manualEntitlementExpiresAt]
  );
  await pool.query(
    `INSERT INTO "AdminAuditLog" (id, "actorUserId", action, "entityType", "entityId", metadata, "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())`,
    [`audit_${randomUUID()}`, input.actorUserId, "billing.repair.mark_manual_prepaid", "billing_subscription", input.localSubscriptionId, JSON.stringify({ manualEntitlementExpiresAt: input.manualEntitlementExpiresAt })]
  );
  return { ok: true as const };
}
