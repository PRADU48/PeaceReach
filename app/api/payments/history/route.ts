import { withApiErrorHandling } from "@/lib/error-core";
import { pool } from "@/lib/db";
import { requireApiAccess } from "@/lib/api-access";
import { fail, ok } from "@/lib/api-response";
import { recordApiRouteMetric } from "@/lib/api-observability";
import { buildSecurityHeaders } from "@/lib/security";
import { isDatabaseConfigured } from "@/lib/shared-persistence";

function hasAuthCookie(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return false;
  }

  return (
    cookieHeader.includes("pacereach_session_v2=") ||
    cookieHeader.includes("pacereach_token=") ||
    cookieHeader.includes("pacereach_session=")
  );
}

const GETHandler = async function GET(request: Request) {
  const startedAt = Date.now();
  try {
    if (!hasAuthCookie(request)) {
      const response = fail("UNAUTHORIZED", "Authentication required", {
        status: 401,
        headers: buildSecurityHeaders(request)
      });
      await recordApiRouteMetric({ request, route: "/api/payments/history", startedAt, status: response.status });
      return response;
    }

    const access = await requireApiAccess({
      request,
      requireLegal: true
    });
    if (!access.ok) {
      return access.response;
    }

    if (process.env.NODE_ENV !== "production" && !isDatabaseConfigured()) {
      const response = ok({
        payments: [],
        total: 0
      }, { headers: buildSecurityHeaders(request) });
      await recordApiRouteMetric({ request, route: "/api/payments/history", startedAt, status: response.status });
      return response;
    }

    const result = await pool.query(
      `SELECT
        p.id,
        p."providerPaymentId" as "razorpayPaymentId",
        p."providerOrderId" as "razorpayOrderId",
        p.amount,
        p.currency,
        p.status,
        p.method,
        p."errorDescription" as error,
        p."createdAt",
        p."updatedAt",
        i.id as "invoiceId",
        i.status as "invoiceStatus"
      FROM "BillingPayment" p
      INNER JOIN "BillingSubscription" s ON s.id = p."subscriptionId"
      LEFT JOIN "BillingInvoice" i ON i.id = p."invoiceId"
      WHERE s."userId" = $1
      ORDER BY p."createdAt" DESC`,
      [access.user.id]
    );

    const payments = result.rows.map((payment) => ({
      ...payment,
      displayAmount: (Number(payment.amount) / 100).toFixed(2)
    }));

    const response = ok({
      payments,
      total: payments.length
    }, { headers: buildSecurityHeaders(request) });
    await recordApiRouteMetric({ request, route: "/api/payments/history", startedAt, status: response.status });
    return response;
  } catch (error) {
    const response = fail(
      "PAYMENT_HISTORY_FAILED",
      error instanceof Error ? error.message : "Failed to fetch payments",
      { status: 500, headers: buildSecurityHeaders(request) }
    );
    await recordApiRouteMetric({ request, route: "/api/payments/history", startedAt, status: response.status, error });
    return response;
  }
}

export const GET = withApiErrorHandling(GETHandler);
