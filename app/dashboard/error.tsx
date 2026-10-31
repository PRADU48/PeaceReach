"use client";

import { useEffect } from "react";
import { logger } from "@/lib/logger";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error({
      message: "ui.dashboard_error",
      error: error.message,
      ...(error.digest && { digest: error.digest }),
      ...(error.stack && { stack: error.stack }),
    });
  }, [error]);

  const isProd = process.env.NODE_ENV === "production";

  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "50vh", padding: "2rem" }}>
      <section className="not-found-card" role="alert" style={{ width: "100%", maxWidth: "500px" }}>
        <div className="not-found-mark-wrap" aria-hidden="true" style={{ display: "flex", justifyContent: "center", marginBottom: "1rem" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="not-found-mark" src="/pacereach-symbol.svg" alt="PaceReach Logo" width={64} height={64} />
        </div>

        <p className="landing-kicker not-found-code">DASHBOARD ERROR</p>
        <h2 className="not-found-title" style={{ fontSize: "1.5rem" }}>Something went wrong in your dashboard</h2>
        
        <p className="muted not-found-copy" style={{ fontSize: "0.9rem" }}>
          An unexpected error occurred while loading this dashboard component. Please try again.
        </p>

        {error.digest && (
          <p className="muted" style={{ fontSize: "0.8rem", marginTop: "0.5rem", fontFamily: "monospace" }}>
            Reference ID: {error.digest}
          </p>
        )}

        {/* Development Only Error Info */}
        {!isProd && (
          <div style={{
            textAlign: "left",
            backgroundColor: "#1a1012",
            color: "#fecdd3",
            padding: "1rem",
            borderRadius: "0.5rem",
            fontSize: "0.85rem",
            overflowX: "auto",
            marginTop: "1.5rem",
            maxHeight: "150px",
            border: "1px solid #4c1d24"
          }}>
            <p style={{ fontWeight: "bold", marginBottom: "0.5rem" }}>[Dev Mode] {error.name}: {error.message}</p>
            {error.stack && <pre style={{ fontSize: "0.75rem", whiteSpace: "pre-wrap" }}>{error.stack}</pre>}
          </div>
        )}

        <div className="not-found-actions" style={{ marginTop: "1.5rem" }}>
          <button onClick={() => reset()} className="landing-primary-cta">
            Try again
          </button>
          <button onClick={() => window.location.reload()} className="ghost-button">
            Reload Page
          </button>
        </div>
      </section>
    </div>
  );
}
