export function mapRazorpaySubscriptionStatus(status: string) {
  if (status === "active") return "ACTIVE";
  if (status === "created") return "PENDING";
  if (status === "halted") return "PAST_DUE";
  if (status === "cancelled") return "CANCELLED";
  if (status === "completed") return "EXPIRED";
  if (status === "expired") return "EXPIRED";
  return "UNKNOWN";
}

export function normalizeSubscriptionStatus(status: string) {
  return status.toUpperCase();
}

export function computeNextRetryAt(attempts: number, now: Date = new Date()) {
  const backoffMs = Math.pow(2, attempts) * 1000; // Exponential backoff in ms
  return new Date(now.getTime() + backoffMs);
}

