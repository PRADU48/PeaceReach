import { logger } from "@/lib/logger";
import { isValidCronRequest } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 10; // INTERNAL-ONLY: Vercel Free limit (10s)

export async function GET(request: Request) {
  if (!isValidCronRequest(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  logger.info("cron.warmup_retired");
  // Mailbox warmup ramp-up is enforced inline during campaign dispatch (lib/campaign-queue.ts + lib/warmup-store.ts).
  // Standalone peer-to-peer warmup cron is retired; no background warmup swap job is active.
  return Response.json({
    success: true,
    retired: true,
    message: "Warmup is handled inline during campaign dispatch; standalone warmup cron is retired."
  });
}
