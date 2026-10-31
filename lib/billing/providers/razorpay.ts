/**
 * Optional Razorpay provider mapping.
 *
 * This file maps internal plan IDs to Razorpay plan IDs.
 * It is NOT imported at app startup — only loaded lazily inside routes that need it.
 *
 * Rules:
 * - Never import this at the top level of env.ts, system-readiness.ts, or instrumentation.ts
 * - Always call getRazorpayPlanId() or getOrCreateRazorpayPlanId() inside the request handler, never at module load time
 * - Missing plan IDs return a controlled AppError (503) not a crash
 */

import { appErrors } from "@/lib/error-core";
import type { BillingPlanId } from "@/lib/billing/plans";

const REQUIRED_RAZORPAY_ENV_VARS = [
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET"
] as const;

const RAZORPAY_PLAN_ENV_VARS = {
  lite: "RAZORPAY_LITE_PLAN_ID",
  starter: "RAZORPAY_STARTER_PLAN_ID"
} as const satisfies Record<BillingPlanId, string>;

function getTrimmedEnvValue(key: string) {
  return process.env[key]?.trim();
}

export function getMissingRazorpayCredentialEnvVars(): string[] {
  return REQUIRED_RAZORPAY_ENV_VARS.filter((key) => !getTrimmedEnvValue(key));
}

export function getMissingRazorpayPlanEnvVars(_planId: BillingPlanId): string[] {
  // Plan ID env vars are no longer required
  return [];
}

export function getMissingRazorpayCheckoutEnvVars(_planId: BillingPlanId): string[] {
  return getMissingRazorpayCredentialEnvVars();
}

export function getRazorpayPlanEnvVarName(planId: BillingPlanId): string {
  return RAZORPAY_PLAN_ENV_VARS[planId];
}

/**
 * Returns true if all required Razorpay credentials are present in the environment.
 * Does NOT throw — safe to call anywhere.
 */
export function isRazorpayConfigured(): boolean {
  return getMissingRazorpayCredentialEnvVars().length === 0;
}

/**
 * Returns the Razorpay plan ID for an internal billing plan ID.
 * Throws AppError(503) if the mapping is not configured — never crashes at startup.
 *
 * Deprecated fallback method, used only if called synchronously or in legacy tests.
 * We prefer async getOrCreateRazorpayPlanId.
 */
export function getRazorpayPlanId(planId: BillingPlanId): string {
  const map: Partial<Record<BillingPlanId, string | undefined>> = {
    lite: getTrimmedEnvValue(RAZORPAY_PLAN_ENV_VARS.lite),
    starter: getTrimmedEnvValue(RAZORPAY_PLAN_ENV_VARS.starter),
  };

  if (!(planId in map)) {
    throw appErrors.unavailable(
      `Razorpay subscription plans are not configured for plan "${planId}". ` +
      "Contact support or try again later."
    );
  }

  const razorpayPlanId = map[planId];
  if (!razorpayPlanId) {
    throw appErrors.billingProviderNotConfigured(["RAZORPAY_" + planId.toUpperCase() + "_PLAN_ID"]);
  }

  return razorpayPlanId;
}

/**
 * Automatically creates or resolves the Razorpay plan ID for an active internal plan ID.
 * Stores resolved plan ID durably in database to avoid duplicate plans.
 */
export async function getOrCreateRazorpayPlanId(internalPlanId: string): Promise<string> {
  const activePlans = ["lite", "starter"];
  if (!activePlans.includes(internalPlanId)) {
    throw appErrors.unavailable(
      `Subscription plan "${internalPlanId}" is not currently available for auto-provisioning.`
    );
  }

  const { BILLING_PLANS } = await import("@/lib/billing/plans");
  const planConfig = BILLING_PLANS[internalPlanId as keyof typeof BILLING_PLANS];
  if (!planConfig) {
    throw new Error(`Invalid billing plan: "${internalPlanId}"`);
  }

  const expectedAmountCents = internalPlanId === "lite" ? 900 : 1900;
  if (planConfig.currency !== "USD" || planConfig.priceCents !== expectedAmountCents) {
    throw new Error(`Plan configuration mismatch. Expected USD and ${expectedAmountCents} cents.`);
  }

  assertRazorpayConfigured();

  const { pool } = await import("@/lib/db");
  const { logger } = await import("@/lib/logger");

  // Check local DB mapping first
  const dbResult = await pool.query(
    `SELECT provider_plan_id FROM billing_provider_plans
     WHERE provider = $1 AND internal_plan_id = $2 AND amount = $3 AND currency = $4 AND period = $5 AND interval = $6 AND active = true
     LIMIT 1`,
    ["razorpay", internalPlanId, expectedAmountCents, "USD", "monthly", 1]
  );

  if (dbResult.rows && dbResult.rows.length > 0) {
    const providerPlanId = dbResult.rows[0].provider_plan_id;
    logger.info("billing.provider_plan_resolved", {
      provider: "razorpay",
      internalPlanId,
      providerPlanId,
      currency: "USD",
      amount: expectedAmountCents
    });
    return providerPlanId;
  }

  // Check deprecated env fallback first (backward compatibility)
  const envVarName = RAZORPAY_PLAN_ENV_VARS[internalPlanId as "lite" | "starter"];
  const envFallbackId = getTrimmedEnvValue(envVarName);

  let providerPlanId = envFallbackId;

  if (!providerPlanId) {
    // Call Razorpay Create Plan API
    const { createRazorpayPlan } = await import("@/lib/billing/razorpay-client");
    const rzpPlan = await createRazorpayPlan({
      period: "monthly",
      interval: 1,
      item: {
        name: `PaceReach ${planConfig.name}`,
        amount: expectedAmountCents,
        currency: "USD",
        description: `PaceReach ${planConfig.name} subscription plan`
      },
      notes: {
        app: "pacereach",
        internalPlanId,
        environment: process.env.NODE_ENV || "development"
      }
    });

    providerPlanId = rzpPlan.id;
  }

  // Store resolved plan ID in billing_provider_plans
  try {
    await pool.query(
      `INSERT INTO billing_provider_plans (
         provider, internal_plan_id, provider_plan_id, amount, currency, period, interval, active, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (provider, internal_plan_id, amount, currency, period, interval) DO NOTHING`,
      [
        "razorpay",
        internalPlanId,
        providerPlanId,
        expectedAmountCents,
        "USD",
        "monthly",
        1,
        true,
        JSON.stringify({ app: "pacereach", autoCreated: !envFallbackId })
      ]
    );

    logger.info("billing.provider_plan_resolved", {
      provider: "razorpay",
      internalPlanId,
      providerPlanId,
      currency: "USD",
      amount: expectedAmountCents
    });
    return providerPlanId;
  } catch (err) {
    // Handle race condition: if insert violates unique constraint, re-read and return it
    const reSelect = await pool.query(
      `SELECT provider_plan_id FROM billing_provider_plans
       WHERE provider = $1 AND internal_plan_id = $2 AND amount = $3 AND currency = $4 AND period = $5 AND interval = $6 AND active = true
       LIMIT 1`,
      ["razorpay", internalPlanId, expectedAmountCents, "USD", "monthly", 1]
    );
    if (reSelect.rows && reSelect.rows.length > 0) {
      return reSelect.rows[0].provider_plan_id;
    }
    throw err;
  }
}

/**
 * Returns the Razorpay API key ID for use in client-side checkout.
 * Throws AppError(503) if not configured.
 */
export function getRazorpayKeyId(): string {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  if (!keyId) {
    throw appErrors.billingProviderNotConfigured(getMissingRazorpayCredentialEnvVars());
  }
  return keyId;
}

/**
 * Asserts that all required Razorpay credentials are configured.
 * Throws AppError(503) with a safe public message if anything is missing.
 * Call this at the start of any Razorpay-backed route handler.
 */
export function assertRazorpayConfigured(): void {
  const missingEnvVars = getMissingRazorpayCredentialEnvVars();
  if (missingEnvVars.length > 0) {
    throw appErrors.billingProviderNotConfigured(missingEnvVars);
  }
}
