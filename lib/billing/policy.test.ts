import test from "node:test";
import assert from "node:assert/strict";
import { clampManualDailyLimit, resolveBillingEntitlement } from "@/lib/billing/policy";

// ─────────────────────────────────────────────────────────────────────────────
// Helper: map_plan_id_to_beta_plan_type logic (mirrors the SQL function)
// Validates that the plan-type mapping used by the migration is sane.
// ─────────────────────────────────────────────────────────────────────────────
function mapPlanIdToBetaPlanType(planId: string): "lite" | "starter" | null {
  switch (planId.toLowerCase().trim()) {
    case "lite":    return "lite";
    case "starter": return "starter";
    default:        return null;
  }
}

function mapSubscriptionStatusToBetaStatus(status: string): "accepted" | "cancelled" {
  return status.toUpperCase() === "ACTIVE" ? "accepted" : "cancelled";
}

test("active provider-backed subscription grants entitlement", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite"
  });
  assert.equal(result.entitled, true);
  assert.equal(result.effectivePlanId, "lite");
  assert.equal(result.dailyQuota, 50);
  assert.equal(result.reason, "provider_active");
});

test("past_due does not grant entitlement", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "PAST_DUE",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite"
  });
  assert.equal(result.entitled, false);
  assert.equal(result.reason, "past_due");
});

test("cancel pending keeps entitlement until effective date", () => {
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "starter",
    cancelAtPeriodEnd: true,
    cancelEffectiveAt: future
  });
  assert.equal(result.entitled, true);
  assert.equal(result.reason, "cancel_pending");
});

test("manual/prepaid expires correctly", () => {
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "manual_prepaid",
    currentPlanId: "starter",
    manualEntitlementExpiresAt: past
  });
  assert.equal(result.entitled, false);
  assert.equal(result.reason, "manual_expired");
});

test("manual daily override clamp max 250/day", () => {
  assert.equal(clampManualDailyLimit(999), 250);
  assert.equal(clampManualDailyLimit(250), 250);
  assert.equal(clampManualDailyLimit(-10), 0);
});

test("invalid/unknown plan fails closed with zero daily quota and no entitlement", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "invalid-plan"
  });
  assert.equal(result.entitled, false);
  assert.equal(result.effectivePlanId, null);
  assert.equal(result.dailyQuota, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// Lite plan ($9/month) — exact quota enforcement
// ─────────────────────────────────────────────────────────────────────────────

test("Lite active subscription grants exactly 50 emails/day", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite"
  });
  assert.equal(result.entitled, true);
  assert.equal(result.effectivePlanId, "lite");
  assert.equal(result.dailyQuota, 50, "Lite must be 50/day, not more");
  assert.equal(result.reason, "provider_active");
});

test("Lite cancelled subscription loses entitlement immediately after effective date", () => {
  const past = new Date(Date.now() - 60 * 1000).toISOString();
  const result = resolveBillingEntitlement({
    subscriptionStatus: "CANCELLED",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite",
    cancelEffectiveAt: past
  });
  assert.equal(result.entitled, false);
  assert.equal(result.dailyQuota, 0);
  assert.equal(result.reason, "cancelled");
});

// ─────────────────────────────────────────────────────────────────────────────
// Starter plan ($19/month) — exact quota enforcement
// ─────────────────────────────────────────────────────────────────────────────

test("Starter active subscription grants exactly 250 emails/day", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "starter"
  });
  assert.equal(result.entitled, true);
  assert.equal(result.effectivePlanId, "starter");
  assert.equal(result.dailyQuota, 250, "Starter must be 250/day, not less");
  assert.equal(result.reason, "provider_active");
});

test("Starter expired subscription grants zero quota", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "EXPIRED",
    subscriptionMode: "provider_backed",
    currentPlanId: "starter"
  });
  assert.equal(result.entitled, false);
  assert.equal(result.dailyQuota, 0);
  assert.equal(result.reason, "expired");
});

// ─────────────────────────────────────────────────────────────────────────────
// Plan isolation: Lite users must never receive Starter limits and vice versa
// ─────────────────────────────────────────────────────────────────────────────

test("Lite user cannot receive Starter (250/day) quota", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite"
  });
  assert.ok(result.dailyQuota < 250, `Lite quota must be < 250, got ${result.dailyQuota}`);
  assert.equal(result.dailyQuota, 50);
});

test("Starter user cannot be downgraded to Lite (50/day) quota", () => {
  const result = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "starter"
  });
  assert.ok(result.dailyQuota > 50, `Starter quota must be > 50, got ${result.dailyQuota}`);
  assert.equal(result.dailyQuota, 250);
});

// ─────────────────────────────────────────────────────────────────────────────
// beta_access sync mapping correctness (mirrors 20260703 migration SQL logic)
// ─────────────────────────────────────────────────────────────────────────────

test("plan→beta_access: lite maps to 'lite' plan type", () => {
  assert.equal(mapPlanIdToBetaPlanType("lite"), "lite");
});

test("plan→beta_access: starter maps to 'starter' plan type", () => {
  assert.equal(mapPlanIdToBetaPlanType("starter"), "starter");
});

test("plan→beta_access: unknown plan maps to null (fail-closed)", () => {
  assert.equal(mapPlanIdToBetaPlanType("enterprise"), null);
  assert.equal(mapPlanIdToBetaPlanType(""), null);
  assert.equal(mapPlanIdToBetaPlanType("free"), null);
});

test("subscriptionStatus→beta_access: ACTIVE maps to 'accepted'", () => {
  assert.equal(mapSubscriptionStatusToBetaStatus("ACTIVE"), "accepted");
  assert.equal(mapSubscriptionStatusToBetaStatus("active"), "accepted");
});

test("subscriptionStatus→beta_access: non-ACTIVE maps to 'cancelled' (fail-closed)", () => {
  for (const status of ["CANCELLED", "PAST_DUE", "EXPIRED", "PENDING", "", "UNKNOWN"]) {
    assert.equal(
      mapSubscriptionStatusToBetaStatus(status),
      "cancelled",
      `Expected 'cancelled' for status '${status}'`
    );
  }
});

test("Lite and Starter quotas are distinct and neither is 0 for active subscriptions", () => {
  const lite = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "lite"
  });
  const starter = resolveBillingEntitlement({
    subscriptionStatus: "ACTIVE",
    subscriptionMode: "provider_backed",
    currentPlanId: "starter"
  });
  assert.ok(lite.dailyQuota > 0, "Lite active must have positive quota");
  assert.ok(starter.dailyQuota > 0, "Starter active must have positive quota");
  assert.notEqual(lite.dailyQuota, starter.dailyQuota, "Lite and Starter quotas must differ");
  assert.ok(starter.dailyQuota > lite.dailyQuota, "Starter must have higher quota than Lite");
});
