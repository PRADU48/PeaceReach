import type { PlanId } from "@/lib/plans";

export const PAYMENTS_DISABLED_ERROR = {
  code: "PAYMENTS_DISABLED",
  message: "Paid checkout is temporarily unavailable. Free beta access is currently active."
} as const;

type PaymentFlagEnv = {
  PAYMENTS_ENABLED?: string | undefined;
};

export function isPaidCheckoutEnabled(env: PaymentFlagEnv = process.env as PaymentFlagEnv) {
  return env.PAYMENTS_ENABLED === "true";
}

export type PricingCheckoutStateInput = {
  paymentsEnabled: boolean;
  freeBetaEnabled: boolean;
  planId: PlanId;
  userPlanId: string | null;
  isRazorpayConfigured: boolean;
  hasPromoCode: boolean;
  isPurchasing: boolean;
};

export function getPricingCheckoutState(input: PricingCheckoutStateInput) {
  const isStarter = input.planId === "starter";
  const isCurrentPlan = input.userPlanId === input.planId;
  const freeBetaLitePath = Boolean(input.freeBetaEnabled && input.planId === "lite");
  const paidCheckoutUnavailable = !input.paymentsEnabled || !input.isRazorpayConfigured;

  return {
    isStarter,
    isCurrentPlan,
    freeBetaLitePath,
    paidCheckoutUnavailable,
    disablePromoInput: isCurrentPlan || input.isPurchasing || !input.paymentsEnabled,
    disableCheckoutButton:
      isCurrentPlan ||
      input.isPurchasing ||
      (!freeBetaLitePath && paidCheckoutUnavailable && !input.hasPromoCode),
    statusMessage: !input.paymentsEnabled
      ? freeBetaLitePath
        ? "Free beta active. Paid plans coming soon."
        : "Paid plans coming soon."
      : !input.isRazorpayConfigured && !input.hasPromoCode
        ? "Paid checkout is temporarily unavailable."
        : null
  };
}
