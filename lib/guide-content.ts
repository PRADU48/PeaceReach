import PLANS, { type Plan, type PlanId } from "@/lib/plans";
import { getPlanUsageLimits } from "@/lib/plan-limits";

export type PlanGuide = {
  title: string;
  summary: string;
  whoItsFor: string[];
  bestFor: string[];
  howToUse: string[];
  dailyOperatingModel: string[];
  successSignals: string[];
  upgradeSignals: string[];
};

const GUIDE_CONTENT: Record<PlanId, PlanGuide> = {
  lite: {
    title: "Lite Guide",
    summary:
      "Lite is the starting point for a solo sender who needs a simple and disciplined cold outreach workflow without extra infrastructure.",
    whoItsFor: [
      "Freelancers validating one offer with one sender inbox.",
      "Consultants sending targeted outreach to a narrow ICP.",
      "Founders who want to launch manually before scaling volume."
    ],
    bestFor: [
      "Low-risk outbound testing with one campaign at a time.",
      "Learning how your copy, list quality, and offer perform before adding complexity.",
      "Running follow-up sequences without buying a larger sending setup too early."
    ],
    howToUse: [
      "Connect one Gmail inbox and keep volume below the daily cap while your sender reputation stabilizes.",
      "Use one focused campaign per audience so you can clearly measure reply quality and bounce patterns.",
      "Start with proven templates, personalize the first line, and keep follow-ups short and relevant.",
      "Review history after every send cycle and refine copy before increasing total output."
    ],
    dailyOperatingModel: [
      "Upload a clean list, create one sequence, and schedule it across the week instead of sending in spikes.",
      "Watch bounce trend and spam-risk alerts before launching the next batch.",
      "Keep recipient segments tight so one inbox is not carrying multiple inconsistent offers.",
      "Treat Lite as a testing lane, not as a scale lane."
    ],
    successSignals: [
      "Bounce rate stays controlled while reply quality improves.",
      "You consistently fill your one active campaign with qualified prospects.",
      "Your offer and template structure become repeatable enough to justify higher volume."
    ],
    upgradeSignals: [
      "You need more than one inbox to protect deliverability.",
      "You want A/B testing, warmup, or inbox rotation.",
      "Your outreach process is working, but Lite volume slows pipeline expansion."
    ]
  },
  starter: {
    title: "Starter Guide",
    summary:
      "Starter is the main operating plan for founders and lean teams who need better deliverability controls, more daily volume, and room to iterate quickly.",
    whoItsFor: [
      "Founders running outbound weekly and needing repeatable pipeline.",
      "Small teams managing multiple campaigns from a compact setup.",
      "Operators who want warmup, rotation, and A/B testing without moving into team workflows yet."
    ],
    bestFor: [
      "Running multiple campaigns safely from two inboxes.",
      "Testing messaging angles and subject lines while preserving inbox health.",
      "Building a real outbound engine with stronger pacing and testing discipline."
    ],
    howToUse: [
      "Connect up to two inboxes, enable warmup habits, and split sends gradually instead of jumping to full capacity.",
      "Use A/B testing on subject lines or opening hooks, but change one variable at a time so results stay interpretable.",
      "Rotate between inboxes when campaigns target similar audiences to avoid stressing one sender.",
      "Use templates as a base layer, then customize per segment to keep response quality high."
    ],
    dailyOperatingModel: [
      "Launch separate campaigns for distinct personas, offers, or geographies.",
      "Check bounce trend and spam-risk alerts before raising daily send volume.",
      "Refresh underperforming copy weekly instead of adding more recipients to weak sequences.",
      "Track what wins, then standardize the best-performing structure across campaigns."
    ],
    successSignals: [
      "One or more campaigns reliably generate replies without inbox instability.",
      "A/B tests produce clear winners you can reuse.",
      "You stay within safe sending volume while increasing coverage and consistency."
    ],
    upgradeSignals: [
      "You need more than two inboxes for safe scale.",
      "More than one teammate needs access to manage campaigns.",
      "You want API access or shared analytics across a broader outbound operation."
    ]
  }
};

export type GuidePlan = Plan & {
  guide: PlanGuide;
  guideStats: {
    dailyLimit: number;
    monthlyLimit: number;
    maxRecipientsPerCampaign: number;
    maxFollowUps: number;
    sendDelay: string;
  };
};

export function getGuidePlan(planId: PlanId): GuidePlan {
  const plan = PLANS.find((entry) => entry.id === planId) as Plan;
  const usage = getPlanUsageLimits(plan);

  return {
    ...plan,
    guide: GUIDE_CONTENT[planId],
    guideStats: {
      dailyLimit: usage.dailyLimit,
      monthlyLimit: usage.monthlyLimit,
      maxRecipientsPerCampaign: usage.maxRecipientsPerCampaign,
      maxFollowUps: usage.maxFollowUps,
      sendDelay: `${usage.sendDelayRangeSeconds.min}-${usage.sendDelayRangeSeconds.max}s`
    }
  };
}

export function getAllGuidePlans() {
  return PLANS.map((plan) => getGuidePlan(plan.id));
}
