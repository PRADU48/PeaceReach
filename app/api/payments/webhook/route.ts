import { withApiErrorHandling } from "@/lib/error-core";
import { fail, ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { enqueueWebhookEvent } from "@/lib/billing/service";
import { getRequestId } from "@/lib/request-context";
import { buildSecurityHeaders } from "@/lib/security";
import { checkRateLimit } from "@/lib/rate-limit";
import { safeCaptureMessage, safeCaptureException } from "@/lib/sentry-safe";
import { ensureRegistrationGuardrails } from "@/lib/system-config";
import { rejectOversizedPayload } from "@/lib/request-guards";

const POSTHandler = async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const payloadTooLargeResponse = rejectOversizedPayload(request, {
      maxBytes: 128 * 1024,
      error: "Webhook payload too large"
    });
    if (payloadTooLargeResponse) {
      await recordApiRouteMetric({ request, route: "/api/payments/webhook", startedAt, status: payloadTooLargeResponse.status });
      return payloadTooLargeResponse;
    }

    const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
    const rateLimit = await checkRateLimit({
      key: `payment-webhook:${clientIp}`,
      limit: 60,
      windowMs: 15 * 60 * 1000
    });
    if (!rateLimit.allowed) {
      const response = fail("RATE_LIMITED", "Too many requests", {
        status: 429,
        headers: buildSecurityHeaders(request)
      });
      await recordApiRouteMetric({ request, route: "/api/payments/webhook", startedAt, status: response.status });
      return response;
    }

    const signature = request.headers.get("x-razorpay-signature");
    if (!signature) {
      safeCaptureMessage("Webhook signature missing", { level: "warning" });
      const response = fail("WEBHOOK_SIGNATURE_MISSING", "Missing webhook signature", {
        status: 400,
        headers: buildSecurityHeaders(request)
      });
      await recordApiRouteMetric({ request, route: "/api/payments/webhook", startedAt, status: response.status });
      return response;
    }

    const rawBody = await request.text();
    const requestId = getRequestId(request);
    const queued = await enqueueWebhookEvent({
      rawBody,
      signature,
      requestId
    });
    await ensureRegistrationGuardrails();

    const response = ok(
      {
        received: true,
        eventId: queued.eventId,
        idempotencyKey: queued.idempotencyKey,
        eventType: queued.eventType
      },
      { status: 202, headers: buildSecurityHeaders(request) }
    );
    await recordApiRouteMetric({ request, route: "/api/payments/webhook", startedAt, status: response.status });
    return response;
  } catch (error) {
    const response = fail(
      "WEBHOOK_PROCESSING_FAILED",
      error instanceof Error ? error.message : "Webhook processing failed",
      { status: 400, headers: buildSecurityHeaders(request) } // 400 so razorpay might retry or we correctly reject
    );
    await recordApiRouteMetric({ request, route: "/api/payments/webhook", startedAt, status: response.status, error });
    safeCaptureException(error, { extra: { route: "/api/payments/webhook" } });
    return response;
  }
}

export const POST = withApiErrorHandling(POSTHandler);
