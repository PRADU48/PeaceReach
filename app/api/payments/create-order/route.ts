import { AppError, withApiErrorHandling } from "@/lib/error-core";
import { ZodError, z } from "zod";
import { createSecurityNonce } from "@/lib/auth-session-store";
import { requireApiAccess } from "@/lib/api-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { fail, ok } from "@/lib/api-response";
import { createSubscriptionCheckoutSession } from "@/lib/billing/service";
import { getRequestId } from "@/lib/request-context";
import { buildSecurityHeaders, enforceCsrfProtection } from "@/lib/security";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { recordMetric } from "@/lib/telemetry";
import { getCheckoutAvailability } from "@/lib/system-config";
import { rejectOversizedPayload } from "@/lib/request-guards";
import { logger } from "@/lib/logger";
import { redeemPromoCodeTrial } from "@/lib/local-store";
import { getBetaCapacityStatus } from "@/lib/beta-access";
import { isDatabaseUnavailable } from "@/lib/shared-persistence";
import { revalidatePath } from "next/cache";

import { LAUNCHED_PLANS, type PlanId } from "@/lib/plans";
import type { BillingPlanId } from "@/lib/billing/plans";
import { PAYMENTS_DISABLED_ERROR, isPaidCheckoutEnabled } from "@/lib/payment-gateway";

const CHECKOUT_ROUTE = "/api/payments/create-order";

const createOrderSchema = z.object({
  // Public self-serve checkout is intentionally limited to the currently launched plans.
  planId: z.enum(LAUNCHED_PLANS as [string, ...string[]]),
  billingCycle: z.enum(["monthly", "yearly"]).default("monthly"),
  promoCode: z.string().trim().min(1).max(64).optional()
});

const POSTHandler = async function POST(request: Request) {
  const startedAt = Date.now();
  const recordCheckoutMetric = (status: number, error?: unknown) =>
    recordApiRouteMetric({ request, route: CHECKOUT_ROUTE, startedAt, status, ...(error !== undefined ? { error } : {}) });

  const billingProviderNotConfiguredResponse = (missingEnvVars: string[]) => {
    logger.error("billing.provider_not_configured", {
      route: CHECKOUT_ROUTE,
      provider: "razorpay",
      missingEnvVars,
      message: "Paid checkout requires Razorpay env vars in Vercel."
    });
    return fail("BILLING_PROVIDER_NOT_CONFIGURED", "Billing provider is not configured", {
      status: 503,
      headers: buildSecurityHeaders(request),
      retryable: false
    });
  };

  try {
    const csrfResponse = enforceCsrfProtection(request, { responseType: "fail" });
    if (csrfResponse) {
      const response = csrfResponse;
      await recordCheckoutMetric(response.status);
      return response;
    }

    const payloadTooLargeResponse = rejectOversizedPayload(request, {
      maxBytes: 12 * 1024,
      error: "Checkout payload too large"
    });
    if (payloadTooLargeResponse) {
      await recordCheckoutMetric(payloadTooLargeResponse.status);
      return payloadTooLargeResponse;
    }

    let rawBody: unknown;
    try {
      rawBody = await request.clone().json();
    } catch {
      const response = fail("INVALID_PAYMENT_REQUEST", "Invalid JSON payload", {
        status: 400,
        headers: buildSecurityHeaders(request)
      });
      await recordCheckoutMetric(response.status);
      return response;
    }

    const rawObject = rawBody && typeof rawBody === "object" ? rawBody as Record<string, unknown> : {};
    const planId = rawObject.planId;
    const validPlans = ["lite", "starter"];
    if (typeof planId !== "string" || !validPlans.includes(planId)) {
      const response = fail("INVALID_PAYMENT_REQUEST", "Invalid billing plan", {
        status: 400,
        headers: buildSecurityHeaders(request)
      });
      await recordCheckoutMetric(response.status);
      return response;
    }

    const body = createOrderSchema.parse(rawBody);
    const normalizedPromoCode = body.promoCode?.trim().toUpperCase();

    if (!isPaidCheckoutEnabled()) {
      const response = fail(PAYMENTS_DISABLED_ERROR.code, PAYMENTS_DISABLED_ERROR.message, {
        status: 503,
        headers: buildSecurityHeaders(request),
        retryable: false
      });
      await recordCheckoutMetric(response.status);
      return response;
    }

    if (!normalizedPromoCode) {
      const { getMissingRazorpayCheckoutEnvVars } = await import("@/lib/billing/providers/razorpay");
      const missingBillingEnvVars = getMissingRazorpayCheckoutEnvVars(body.planId as BillingPlanId);
      if (missingBillingEnvVars.length > 0) {
        const response = billingProviderNotConfiguredResponse(missingBillingEnvVars);
        await recordCheckoutMetric(response.status);
        return response;
      }
    }

    const access = await requireApiAccess({
      request,
      requireLegal: true
    });
    if (!access.ok) {
      return access.response;
    }

    const rateLimit = await checkRateLimit({
      key: `payment-create-order:${access.user.id}`,
      limit: 10,
      windowMs: 15 * 60 * 1000
    });
    if (!rateLimit.allowed) {
      const response = fail("RATE_LIMITED", "Too many payment attempts. Try again later.", {
        status: 429,
        headers: buildSecurityHeaders(request)
      });
      await recordCheckoutMetric(response.status);
      return response;
    }

    const checkoutAvailability = await getCheckoutAvailability();
    if (!checkoutAvailability.allowed) {
      logger.warn("checkout.shutdown", {
        status: checkoutAvailability.status,
        webhookBacklog: checkoutAvailability.snapshot.webhookBacklog,
        emailBacklog: checkoutAvailability.snapshot.emailBacklog,
        dbHealthy: checkoutAvailability.snapshot.dbHealthy
      });
      const response = fail(
        "SYSTEM_BUSY",
        checkoutAvailability.status === "maintenance"
          ? "Checkout temporarily unavailable for maintenance."
          : "System busy",
        {
          status: 503,
          headers: buildSecurityHeaders(request),
          details: {
            status: checkoutAvailability.status
          }
        }
      );
      await recordCheckoutMetric(response.status);
      return response;
    }

    if (normalizedPromoCode) {
      const { validatePromoCode } = await import("@/lib/payment-promotions");
      const validation = validatePromoCode(normalizedPromoCode, body.planId as PlanId, body.billingCycle);

      if (!validation.valid || !validation.promo) {
        const response = fail(
          "INVALID_PROMO_CODE",
          validation.reason || "The promo code you entered is invalid.",
          { status: 400, headers: buildSecurityHeaders(request) }
        );
        await recordCheckoutMetric(response.status);
        return response;
      }

      const redemption = await redeemPromoCodeTrial({
        userId: access.user.id,
        promoCode: validation.promo.code,
        planId: validation.promo.planId,
        maxRedemptions: validation.promo.maxRedemptions,
        trialDays: validation.promo.trialDays
      });

      if (redemption.status === "already_redeemed") {
        const response = fail(
          "PROMO_ALREADY_REDEEMED",
          "You have already redeemed this promo code.",
          { status: 400, headers: buildSecurityHeaders(request) }
        );
        await recordCheckoutMetric(response.status);
        return response;
      }

      if (redemption.status === "limit_reached") {
        const response = fail(
          "PROMO_LIMIT_REACHED",
          "This promo code has reached its redemption limit.",
          {
            status: 409,
            headers: buildSecurityHeaders(request)
          }
        );
        await recordCheckoutMetric(response.status);
        return response;
      }

      try {
        revalidatePath("/dashboard");
        revalidatePath("/onboarding");
        revalidatePath("/pricing");
      } catch (err) {
        logger.error("checkout.revalidation_failed", { error: err instanceof Error ? err.message : String(err) });
      }

      const response = ok(
        {
          redirectUrl: `/dashboard?trial=${validation.promo.code.toLowerCase()}_${validation.promo.trialDays}d`,
          currentPlanId: validation.promo.planId,
          subscriptionStatus: "ACTIVE",
          subscriptionExpiresAt: redemption.status === "granted" ? redemption.trialEndsAt.toISOString() : null
        },
        { headers: buildSecurityHeaders(request) }
      );
      await recordCheckoutMetric(response.status);
      return response;
    }

    const session = await (async () => {
      // Beta seat capacity check (when DB batch dispatcher is enabled)
      if (process.env.ENABLE_DB_BATCH_DISPATCHER === "true") {
        const capacity = await getBetaCapacityStatus();
        const tier = body.planId === "lite" ? "lite" : "starter";
        const tierCapacity = capacity[tier];

        if (!tierCapacity.available) {
          logger.warn("checkout.beta_seats_exhausted", {
            planId: body.planId,
            tier,
            current: tierCapacity.current,
            max: tierCapacity.max,
            totalCurrent: capacity.total.current,
            totalMax: capacity.total.max
          });
          throw Object.assign(new Error(`Beta seats for the ${tier} plan are currently full. You've been added to the waitlist.`), {
            code: "BETA_SEATS_EXHAUSTED"
          });
        }
      }

      return createSubscriptionCheckoutSession({
        userId: access.user.id,
        userEmail: access.user.email,
        planId: body.planId as PlanId,
        billingCycle: body.billingCycle,
        ...(body.promoCode ? { promoCode: body.promoCode } : {})
      });
    })();
    const checkoutNonce = await createSecurityNonce({
      scope: "billing.checkout.verify",
      userId: access.user.id,
      requestId: getRequestId(request),
      metadata: {
        internalOrderId: session.internalOrderId,
        razorpaySubscriptionId: session.providerSubscriptionId
      }
    });
    await recordMetric({
      category: "billing",
      name: "checkout.created",
      tags: { userId: access.user.id, planId: body.planId, billingCycle: body.billingCycle },
      request
    });

    const response = ok(
      {
        key_id: session.keyId,
        id: session.providerSubscriptionId,
        subscription_id: session.providerSubscriptionId,
        amount: session.amount,
        currency: session.currency,
        internal_order_id: session.internalOrderId,
        local_subscription_id: session.subscriptionId,
        checkout_nonce: checkoutNonce
      },
      { headers: buildSecurityHeaders(request) }
    );
    await recordCheckoutMetric(response.status);
    return response;
  } catch (error) {
    const isValidationError = error instanceof ZodError;
    const isBetaSeatsError =
      error instanceof Error &&
      "code" in error &&
      (error as Error & { code?: unknown }).code === "BETA_SEATS_EXHAUSTED";
    const isBillingProviderError = error instanceof AppError && error.code === "BILLING_PROVIDER_NOT_CONFIGURED";

    if (isBetaSeatsError) {
      const response = fail(
        "BETA_SEATS_EXHAUSTED",
        error instanceof Error ? error.message : "Beta seats are full. You've been added to the waitlist.",
        { status: 403, headers: buildSecurityHeaders(request) }
      );
      await recordCheckoutMetric(response.status, error);
      return response;
    }

    if (isBillingProviderError) {
      const missingEnvVars = Array.isArray(error.details?.missingEnvVars)
        ? error.details.missingEnvVars.filter((entry): entry is string => typeof entry === "string")
        : [];
      const response = billingProviderNotConfiguredResponse(missingEnvVars);
      await recordCheckoutMetric(response.status, error);
      return response;
    }

    if (isDatabaseUnavailable(error)) {
      logger.warn("checkout.database_unavailable", {
        route: CHECKOUT_ROUTE,
        message: error instanceof Error ? error.message : String(error)
      });
      const response = fail(
        "DATABASE_UNAVAILABLE",
        "Checkout temporarily unavailable. Please try again shortly.",
        { status: 503, headers: buildSecurityHeaders(request), retryable: true }
      );
      await recordCheckoutMetric(response.status, error);
      return response;
    }

    const response = fail(
      isValidationError ? "INVALID_PAYMENT_REQUEST" : "PAYMENT_CREATE_FAILED",
      error instanceof Error ? error.message : "Failed to create billing session",
      { status: isValidationError ? 400 : 500, headers: buildSecurityHeaders(request) }
    );
    await recordCheckoutMetric(response.status, error);
    return response;
  }
}

export const POST = withApiErrorHandling(POSTHandler);
