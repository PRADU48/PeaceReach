export const TRIAL_SEND_LIMIT = 75;
export const TRIAL_WARNING_THRESHOLD = 0.8;

export type TrialUserFields = {
  trialActive?: boolean | null | undefined;
  currentPlanId?: string | null | undefined;
  subscriptionStatus?: string | null | undefined;
  subscriptionExpiresAt?: Date | string | null | undefined;
};

export function isTrialActive(user: TrialUserFields) {
  return user.trialActive === true;
}

export function getTrialSendLimit(user: TrialUserFields) {
  return isTrialActive(user) ? TRIAL_SEND_LIMIT : null;
}

export function applyTrialToDailyCap(planDailyLimit: number, effectiveCap: number, user: TrialUserFields) {
  const trialLimit = getTrialSendLimit(user);
  if (trialLimit === null) {
    return effectiveCap;
  }
  return Math.min(effectiveCap, planDailyLimit, trialLimit);
}

export function getTrialUsageState(sentToday: number, user: TrialUserFields) {
  const limit = getTrialSendLimit(user);
  if (limit === null) {
    return { active: false as const, limit: null, sentToday, remaining: null, nearLimit: false };
  }

  const remaining = Math.max(0, limit - sentToday);
  const nearLimit = sentToday >= limit * TRIAL_WARNING_THRESHOLD;

  return { active: true as const, limit, sentToday, remaining, nearLimit };
}
