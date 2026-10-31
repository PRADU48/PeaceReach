import test from "node:test";
import assert from "node:assert/strict";
import { isProviderSubscriptionIdValid } from "@/lib/billing/service";
import { getPlanById, getPlanUsageLimits, planSupportsFeature } from "@/lib/plan-limits";

test("valid provider subscription id must start with sub_", () => {
  assert.equal(isProviderSubscriptionIdValid("sub_123"), true);
  assert.equal(isProviderSubscriptionIdValid("order_123"), false);
  assert.equal(isProviderSubscriptionIdValid(""), false);
  assert.equal(isProviderSubscriptionIdValid(null), false);
  assert.equal(isProviderSubscriptionIdValid(undefined), false);
});

test("missing or invalid plan limits and fallback gating validation", () => {
  // Test that 'free' plan is no longer valid
  const freePlan = getPlanById("free");
  assert.equal(freePlan, null);
  
  // Test fallback behavior for invalid/unknown plans (must be null)
  const fallbackPlan = getPlanById("invalid-plan-name");
  assert.equal(fallbackPlan, null);
  
  // Test that null plan yields zero limits
  const fallbackLimits = getPlanUsageLimits(null);
  assert.equal(fallbackLimits.dailyLimit, 0);
  assert.equal(fallbackLimits.smtpInboxLimit, 0);
  assert.equal(fallbackLimits.maxFollowUps, 0);
  assert.equal(fallbackLimits.activeCampaignLimit, 0);
  assert.equal(fallbackLimits.maxRecipientsPerCampaign, 0);

  // Test that null plan has no features supported
  assert.equal(planSupportsFeature(null, "warmup"), false);
});
