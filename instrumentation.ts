type CaptureRequestError = (...args: unknown[]) => unknown;

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const { installRuntimeErrorHooks } = await import("@/lib/runtime-error-hooks");
      const { assertProductionStartupReadiness } = await import("@/lib/system-readiness");

      installRuntimeErrorHooks();
      await assertProductionStartupReadiness();

      if (process.env.NODE_ENV !== "production") {
        const { startLocalWorkerPoll } = await import("@/lib/local-worker-poll");
        startLocalWorkerPoll();
      }
    } catch (error) {
      // Log but never rethrow — optional service misconfiguration must not crash
      // all serverless routes. Routes that need specific services will validate
      // their own dependencies lazily and return structured JSON errors.
      console.error(JSON.stringify({
        level: "warn",
        message: "instrumentation.startup_check_failed",
        note: "App will continue. Optional services may be unavailable.",
        error: error instanceof Error ? error.message : String(error)
      }));
    }
  }
}

export const onRequestError: CaptureRequestError = async (...args) => {
  void args;
  return;
};
