import { timingSafeStringEqual } from "@/lib/security";

// Shared helper for cron route validation
export function isValidCronRequest(request: Request): boolean {
  const candidates = [process.env.CRON_SECRET, process.env.INTERNAL_WORKER_SECRET]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  if (candidates.length === 0) {
    return false;
  }

  // 1. Header validation
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }

  const token = authHeader.substring(7);
  return candidates.some((secret) => timingSafeStringEqual(token, secret));
}
