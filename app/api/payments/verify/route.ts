import { withApiErrorHandling } from "@/lib/error-core";
import { z } from "zod";
import { consumeSecurityNonce, recordSecurityEvent } from "@/lib/auth-session-store";
import { requireApiAccess } from "@/lib/api-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail, ok } from "@/lib/api-response";
import { recordClientCheckoutConfirmation } from "@/lib/billing/service";
import { getRequestId } from "@/lib/request-context";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { recordMetric } from "@/lib/telemetry";
import { rejectOversizedPayload } from "@/lib/request-guards";

const verifyPaymentSchema = z.object({
  razorpay_subscription_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
  internal_order_id: z.string().min(1).optional(),
  checkout_nonce: z.string().uuid()
});

const POSTHandler = async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const csrfResponse = enforceCsrfProtection(request, { responseType: "fail" });
    if (csrfResponse) {
      const response = csrfResponse;
      await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: response.status });
      return response;
    }

    const payloadTooLargeResponse = rejectOversizedPayload(request, {
      maxBytes: 12 * 1024,
      error: "Payment verification payload too large"
    });
    if (payloadTooLargeResponse) {
      await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: payloadTooLargeResponse.status });
      return payloadTooLargeResponse;
    }

    const access = await requireApiAccess({
      request,
      requireLegal: true
    });
    if (!access.ok) {
      return access.response;
    }

    const rateLimit = await checkRateLimit({
      key: `payment-verify:${access.user.id}`,
      limit: 20,
      windowMs: 15 * 60 * 1000
    });
    if (!rateLimit.allowed) {
      const response = fail("RATE_LIMITED", "Too many payment verification attempts. Try again later.", {
        status: 429,
        headers: buildSecurityHeaders(request)
      });
      await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: response.status });
      return response;
    }

    const body = verifyPaymentSchema.parse(await request.json());
    const nonceConsumed = await consumeSecurityNonce({
      scope: "billing.checkout.verify",
      nonce: body.checkout_nonce,
      userId: access.user.id
    });
    if (!nonceConsumed) {
      await recordSecurityEvent({
        userId: access.user.id,
        eventType: "billing.checkout.replay_rejected",
        severity: "warn",
        requestId: getRequestId(request),
        metadata: {
          internalOrderId: body.internal_order_id ?? null,
          razorpaySubscriptionId: body.razorpay_subscription_id
        }
      });
      const response = fail("PAYMENT_REPLAY_REJECTED", "Checkout verification token is invalid or expired", {
        status: 409,
        headers: buildSecurityHeaders(request)
      });
      await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: response.status });
      return response;
    }

    const confirmationArgs: Parameters<typeof recordClientCheckoutConfirmation>[0] = {
      razorpaySubscriptionId: body.razorpay_subscription_id,
      providerPaymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
      userId: access.user.id
    };
    if (body.internal_order_id) confirmationArgs.internalOrderId = body.internal_order_id;
    const confirmation = await recordClientCheckoutConfirmation(confirmationArgs);
    await recordMetric({
      category: "billing",
      name: "payment.verify.success",
      tags: { userId: access.user.id },
      request
    });

    const response = ok(
      {
        success: true,
        state: confirmation.state,
        internalOrderId: confirmation.internalOrderId,
        subscriptionId: confirmation.razorpaySubscriptionId,
        redirectUrl: "/dashboard?billing=processing"
      },
      { headers: buildSecurityHeaders(request) }
    );
    await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: response.status });
    return response;
  } catch (error) {
    const response = fail(
      "PAYMENT_VERIFY_FAILED",
      error instanceof Error ? error.message : "Payment verification failed",
      { status: 500, headers: buildSecurityHeaders(request) }
    );
    await recordApiRouteMetric({ request, route: "/api/payments/verify", startedAt, status: response.status, error });
    return response;
  }
}

export const POST = withApiErrorHandling(POSTHandler);
