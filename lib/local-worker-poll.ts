import { logger } from "@/lib/logger";

let localWorkerStarted = false;

export function startLocalWorkerPoll() {
  if (localWorkerStarted || process.env.NODE_ENV === "production") {
    return;
  }
  localWorkerStarted = true;

  logger.info("system.local_worker_started", { message: "Starting local dev-only queue worker polling" });

  // Run every 15 seconds to simulate cron and process delayed emails
  setInterval(() => {
    const port = process.env.PORT || "3000";
    const secret = process.env.INTERNAL_WORKER_SECRET || process.env.CRON_SECRET || "cron_secret";
    
    fetch(`http://localhost:${port}/api/internal/worker`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${secret}`
      }
    })
      .then((res) => res.json())
      .then((data) => {
        // Optionally log if it actually did work
        if (data && data.success && data.counts && data.counts.sent > 0) {
          logger.info("system.local_worker_tick", { sent: data.counts.sent });
        }
      })
      .catch(() => {
        // Silent catch, the dev server might not be fully up or port changed
      });
  }, 15000);
}
