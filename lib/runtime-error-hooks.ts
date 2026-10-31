import { logger } from "@/lib/logger";

let installed = false;

export function installRuntimeErrorHooks() {
  if (installed) return;
  if (process.env.NEXT_RUNTIME && process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  if (typeof process === "undefined" || typeof process.on !== "function") {
    return;
  }
  installed = true;

  process.on("unhandledRejection", (reason) => {
    logger.error("runtime.unhandled_rejection", {
      reason: reason instanceof Error ? { name: reason.name, message: reason.message, stack: reason.stack } : reason
    });
  });

  process.on("uncaughtException", (error) => {
    logger.error("runtime.uncaught_exception", {
      error: { name: error.name, message: error.message, stack: error.stack }
    });
  });
}
