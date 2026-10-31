import { timingSafeStringEqual } from "@/lib/security";

// Shared helper for cron route validation
export function isValidCronRequest(request: Request): boolean {
  const cronSecret = process.env.INTERNAL_WORKER_SECRET || process.env.CRON_SECRET;
  if (!cronSecret) {
    return false;
  }

  // 1. Header validation
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }

  const token = authHeader.substring(7);
  return timingSafeStringEqual(token, cronSecret);
}
