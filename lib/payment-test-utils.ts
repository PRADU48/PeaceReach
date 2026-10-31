/**
 * Razorpay Payment Test Utilities
 * Use these for testing payment flows in development
 */

import { dbClient } from "@/lib/drizzle-client";

interface TestPaymentOptions {
  userId: string;
  amount: number;
  currency?: string | undefined;
  status?: "PENDING" | "AUTHORIZED" | "CAPTURED" | "FAILED" | undefined;
}

type TestWebhookEventType = "payment.captured" | "payment.failed" | "payment.authorized";

type TestWebhookPaymentStatus = "failed" | "captured" | "authorized";

interface TestWebhookPaymentEntity {
  id: string;
  entity: "payment";
  amount: number;
  currency: string;
  status: TestWebhookPaymentStatus;
  method: string;
  order_id: string;
  created_at: number;
  error_code?: string | undefined;
  error_description?: string | undefined;
}

interface TestWebhookPayload {
  entity: "event";
  event: TestWebhookEventType;
  contains: ["payment"];
  payload: {
    payment: {
      entity: TestWebhookPaymentEntity;
    };
  };
}

/**
 * Create a test payment record (for development/testing only)
 */
export async function createTestPayment({
  userId,
  amount,
  currency = "USD",
  status = "CAPTURED",
}: TestPaymentOptions) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test utilities cannot be used in production");
  }

  const orderId = `test_order_${Date.now()}`;
  const paymentId = `test_pay_${Date.now()}`;

  // Create payment session
  const paymentSession = await dbClient.paymentSession.create({
    data: {
      userId,
      razorpayOrderId: orderId,
      amount: amount * 100, // Convert to smallest unit
      currency,
      status: "CAPTURED",
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    } as any,
  });

  // Create payment record
  const payment = await dbClient.payment.create({
    data: {
      userId,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: "test_signature",
      amount: amount * 100,
      currency,
      status,
      method: "test_card",
    } as any,
  });

  return {
    sessionId: paymentSession ? paymentSession.id : "",
    paymentId: payment ? payment.id : "",
    orderId,
    paymentIdFromRazorpay: paymentId,
  };
}

/**
 * Get test payment statistics
 */
export async function getTestPaymentStats(userId: string) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test utilities cannot be used in production");
  }

  const payments = await dbClient.payment.findMany({
    where: { userId },
  });

  const totalAmount = payments.reduce((sum: number, p: any) => sum + (p.amount ?? 0), 0);
  const successCount = payments.filter((p: any) => p.status === "CAPTURED").length;
  const failedCount = payments.filter((p: any) => p.status === "FAILED").length;

  return {
    totalPayments: payments.length,
    successfulPayments: successCount,
    failedPayments: failedCount,
    totalAmountInSmallestUnit: totalAmount,
    totalAmount: (totalAmount / 100).toFixed(2),
    averageTransaction: payments.length > 0
      ? ((totalAmount / payments.length) / 100).toFixed(2)
      : "0.00",
  };
}

/**
 * Clear all test payments for a user
 */
export async function clearTestPayments(userId: string) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test utilities cannot be used in production");
  }

  const deletedSessions = await dbClient.paymentSession.deleteMany({
    where: { userId },
  });

  const deletedPayments = await dbClient.payment.deleteMany({
    where: { userId },
  });

  return {
    sessionsDeleted: deletedSessions.count,
    paymentsDeleted: deletedPayments.count,
  };
}

/**
 * Generate test webhook event payload
 */
export function generateTestWebhookPayload(
  eventType: TestWebhookEventType,
  paymentId: string,
  orderId: string
) {
  const basePayload: TestWebhookPayload = {
    entity: "event",
    event: eventType,
    contains: ["payment"],
    payload: {
      payment: {
        entity: {
          id: paymentId,
          entity: "payment",
          amount: 99900,
          currency: "USD",
          status: eventType === "payment.failed" ? "failed" : "captured",
          method: "card",
          order_id: orderId,
          created_at: Math.floor(Date.now() / 1000),
        },
      },
    },
  };

  if (eventType === "payment.failed") {
    return {
      ...basePayload,
      payload: {
        payment: {
          entity: {
            ...basePayload.payload.payment.entity,
            status: "failed",
            error_code: "BAD_REQUEST_ERROR",
            error_description: "Payment failed due to test",
          },
        },
      },
    };
  }

  return basePayload;
}

/**
 * Test API endpoints (development only)
 */
export async function testCreateOrder() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test utilities cannot be used in production");
  }

  const response = await fetch("http://localhost:3000/api/payments/create-order", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Add your JWT token here for testing
    },
    body: JSON.stringify({
      amount: 499,
      currency: "USD",
      description: "Test Payment",
    }),
  });

  return response.json();
}

export async function testPaymentHistory() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test utilities cannot be used in production");
  }

  const response = await fetch("http://localhost:3000/api/payments/history", {
    method: "GET",
    headers: {
      // Add your JWT token here for testing
    },
  });

  return response.json();
}
