"use client";

/**
 * Fallback UI for failed API loads.
 * Shows a structured error message with optional retry.
 */
export function ApiErrorFallback({
  message = "Failed to load data. Please try again.",
  onRetry
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <section className="api-error-fallback" role="alert">
      <div className="api-error-fallback-icon" aria-hidden="true">⚠</div>
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="ghost-button" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </section>
  );
}
