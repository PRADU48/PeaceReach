import { SUBSCRIPTION_STATUSES } from "@/lib/billing/constants";

export type BillingEntitlementInput = {
  subscriptionStatus: string | null | undefined;
  subscriptionMode: string | null | undefined;
  currentPlanId: string | null | undefined;
  currentPeriodEnd?: Date | string | null;
  cancelAtPeriodEnd?: boolean | null;
  cancelEffectiveAt?: Date | string | null;
  manualEntitlementExpiresAt?: Date | string | null;
  manualDailyLimitOverride?: number | null;
  now?: Date;
};

export type BillingEntitlementOutput = {
  entitled: boolean;
  effectivePlanId: string | null;
  dailyQuota: number;
  reason:
    | "provider_active"
    | "cancel_pending"
    | "past_due"
    | "cancelled"
    | "expired"
    | "manual_active"
    | "manual_expired"
    | "invalid_provider_id"
    | "none";
};

const PLAN_DAILY_LIMIT: Record<string, number> = {
  lite: 50,
  starter: 250
};

function toDate(value: Date | string | null | undefined) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getPlanDailyLimit(planId: string | null | undefined) {
  if (!planId) return 0;
  return PLAN_DAILY_LIMIT[planId] ?? 0;
}

export function clampManualDailyLimit(limit: number | null | undefined) {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return null;
  return Math.max(0, Math.min(250, Math.floor(limit)));
}

export function resolveBillingEntitlement(input: BillingEntitlementInput): BillingEntitlementOutput {
  const now = input.now ?? new Date();
  const status = (input.subscriptionStatus ?? "").toUpperCase();
  const mode = (input.subscriptionMode ?? "").toLowerCase();
  if (mode === "invalid_provider_id") {
    return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "invalid_provider_id" };
  }

  const isPlanValid = input.currentPlanId ? Object.prototype.hasOwnProperty.call(PLAN_DAILY_LIMIT, input.currentPlanId) : false;
  if (!isPlanValid) {
    return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "none" };
  }

  const planLimit = getPlanDailyLimit(input.currentPlanId);
  const manualLimit = clampManualDailyLimit(input.manualDailyLimitOverride);
  const dailyQuota = manualLimit ?? planLimit;

  if (mode === "manual_prepaid" || mode === "legacy_local_only") {
    const expiry = toDate(input.manualEntitlementExpiresAt);
    if (expiry && expiry.getTime() > now.getTime()) {
      return {
        entitled: true,
        effectivePlanId: input.currentPlanId ?? null,
        dailyQuota,
        reason: "manual_active"
      };
    }
    return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "manual_expired" };
  }

  if (status === SUBSCRIPTION_STATUSES.ACTIVE) {
    const cancelAt = Boolean(input.cancelAtPeriodEnd);
    const effective = toDate(input.cancelEffectiveAt) ?? toDate(input.currentPeriodEnd);
    if (cancelAt && effective && effective.getTime() > now.getTime()) {
      return {
        entitled: true,
        effectivePlanId: input.currentPlanId ?? null,
        dailyQuota,
        reason: "cancel_pending"
      };
    }
    return {
      entitled: true,
      effectivePlanId: input.currentPlanId ?? null,
      dailyQuota,
      reason: "provider_active"
    };
  }

  if (status === SUBSCRIPTION_STATUSES.PAST_DUE) {
    return {
      entitled: false,
      effectivePlanId: null,
      dailyQuota: 0,
      reason: "past_due"
    };
  }

  if (status === SUBSCRIPTION_STATUSES.CANCELLED) {
    const effective = toDate(input.cancelEffectiveAt) ?? toDate(input.currentPeriodEnd);
    if (effective && effective.getTime() > now.getTime()) {
      return {
        entitled: true,
        effectivePlanId: input.currentPlanId ?? null,
        dailyQuota,
        reason: "cancel_pending"
      };
    }
    return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "cancelled" };
  }

  if (status === SUBSCRIPTION_STATUSES.EXPIRED) {
    return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "expired" };
  }

  return { entitled: false, effectivePlanId: null, dailyQuota: 0, reason: "none" };
}
