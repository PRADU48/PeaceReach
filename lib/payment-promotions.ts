import type { PlanId } from "@/lib/plans";
import { logger } from "@/lib/logger";

type BillingCycle = "monthly" | "yearly";

export type PaymentPricing = {
  amount: number;
  currency: string;
  promoCode: string | null;
  originalAmount: number;
  originalCurrency: string;
};

type PaymentNotesShape = {
  promoCode?: string | null | undefined;
};

const DEFAULT_CURRENCY = "USD";

export type PromoDefinition = {
  code: string;
  planId: PlanId;
  billingCycle: BillingCycle;
  maxRedemptions: number;
  trialDays: number;
  isActive: boolean;
  expiresAt?: string; // ISO date string
};

export function getPromoDefinitions(): PromoDefinition[] {
  const jsonStr = process.env.PROMO_CODES_JSON;
  if (!jsonStr) {
    if (process.env.NODE_ENV === "production") {
      return [];
    }

    // Development-only smoke promo. Production access must be configured
    // explicitly through PROMO_CODES_JSON or paid through Razorpay.
    return [
      {
        code: "DEVP_PACEREACH",
        planId: "lite",
        billingCycle: "monthly",
        maxRedemptions: 26,
        trialDays: 180,
        isActive: true,
        expiresAt: "2030-12-31T23:59:59.999Z"
      }
    ];
  }

  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed as PromoDefinition[];
    }
  } catch (err) {
    logger.error("promotions.parse_failed", { error: err instanceof Error ? err.message : String(err) });
  }
  return [];
}

export function validatePromoCode(code: string, planId: PlanId, billingCycle: BillingCycle): { valid: boolean; promo?: PromoDefinition; reason?: string } {
  const normalizedCode = code.trim().toUpperCase();
  const promos = getPromoDefinitions();
  const promo = promos.find(p => p.code.trim().toUpperCase() === normalizedCode);

  if (!promo) {
    return { valid: false, reason: "The promo code you entered is invalid." };
  }

  if (!promo.isActive) {
    return { valid: false, reason: "This promo code is no longer active." };
  }

  if (promo.expiresAt && new Date(promo.expiresAt).getTime() < Date.now()) {
    return { valid: false, reason: "This promo code has expired." };
  }

  if (promo.planId !== planId) {
    return { valid: false, reason: `This promo code is only valid for the ${promo.planId} plan.` };
  }

  if (promo.billingCycle !== billingCycle) {
    return { valid: false, reason: `This promo code is only valid for ${promo.billingCycle} billing.` };
  }

  return { valid: true, promo };
}

export function getPromoCodeFromPaymentNotes(notes?: string | null) {
  if (!notes) {
    return null;
  }

  try {
    const parsed = JSON.parse(notes) as PaymentNotesShape;
    const promoCode = parsed.promoCode?.trim().toUpperCase();
    return promoCode || null;
  } catch {
    return null;
  }
}

export function resolvePaymentPricing(input: {
  planId: PlanId;
  billingCycle: BillingCycle;
  baseAmount: number;
  promoCode?: string | null;
  redemptionCount?: number;
}): PaymentPricing {
  const normalizedPromoCode = input.promoCode?.trim().toUpperCase() || null;
  const pricing: PaymentPricing = {
    amount: input.baseAmount,
    currency: DEFAULT_CURRENCY,
    promoCode: null,
    originalAmount: input.baseAmount,
    originalCurrency: DEFAULT_CURRENCY
  };

  if (!normalizedPromoCode) {
    return pricing;
  }

  const { valid, promo } = validatePromoCode(normalizedPromoCode, input.planId, input.billingCycle);

  if (!valid || !promo) {
    return pricing;
  }

  if (
    typeof promo.maxRedemptions === "number" &&
    (input.redemptionCount ?? 0) >= promo.maxRedemptions
  ) {
    return pricing;
  }

  return {
    amount: input.baseAmount,
    currency: DEFAULT_CURRENCY,
    promoCode: promo.code,
    originalAmount: input.baseAmount,
    originalCurrency: DEFAULT_CURRENCY
  };
}
