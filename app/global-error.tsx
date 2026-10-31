"use client";

import { useEffect } from "react";
import { logger } from "@/lib/logger";

export default function GlobalError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error({
      message: "ui.global_error",
      error: error.message,
      ...(error.digest && { digest: error.digest }),
      ...(error.stack && { stack: error.stack }),
    });
  }, [error]);

  const isProd = process.env.NODE_ENV === "production";

  return (
    <html lang="en">
      <body>
        <main className="app-shell not-found-shell">
          <section className="not-found-card" role="alert">
            <div className="not-found-mark-wrap" aria-hidden="true" style={{ display: "flex", justifyContent: "center", marginBottom: "1.5rem" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="not-found-mark" src="/pacereach-symbol.svg" alt="PaceReach Logo" width={80} height={80} />
            </div>

            <p className="landing-kicker not-found-code">FATAL ERROR</p>
            <h1 className="not-found-title">Something went wrong</h1>
            
            <p className="muted not-found-copy">
              A rendering error interrupted the request. Please try again or reload the page.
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
                maxHeight: "200px",
                border: "1px solid #4c1d24"
              }}>
                <p style={{ fontWeight: "bold", marginBottom: "0.5rem" }}>[Dev Mode] {error.name}: {error.message}</p>
                {error.stack && <pre style={{ fontSize: "0.75rem", whiteSpace: "pre-wrap" }}>{error.stack}</pre>}
              </div>
            )}

            <div className="not-found-actions" style={{ marginTop: "2rem" }}>
              <button onClick={() => reset()} className="landing-primary-cta">
                Try again
              </button>
              <button onClick={() => window.location.reload()} className="ghost-button">
                Reload Page
              </button>
            </div>

            <p className="not-found-footnote" style={{ marginTop: "2rem" }}>PaceReach keeps the path simple and the layout centered.</p>
          </section>
        </main>
      </body>
    </html>
  );
}
