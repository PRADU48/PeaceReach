"use client";

import React from "react";
import { logger } from "@/lib/logger";

type ErrorBoundaryProps = {
  children: React.ReactNode;
  fallbackTitle?: string | undefined;
  fallbackMessage?: string | undefined;
};

type ErrorBoundaryState = {
  hasError: boolean;
  error: Error | null;
};

/**
 * React Error Boundary for catching render errors in client components.
 * Prevents blank-screen crashes by showing a recovery UI with retry.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    logger.error("ui.error_boundary", {
      error: {
        name: error.name,
        message: error.message,
      },
      componentStack: info.componentStack
    });
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <section className="error-boundary-fallback" role="alert">
          <h2>{this.props.fallbackTitle || "Something went wrong"}</h2>
          <p className="muted" style={{ marginTop: 8 }}>
            {this.props.fallbackMessage ||
              "An unexpected error occurred. Please try again or refresh the page."}
          </p>
          {this.state.error && process.env.NODE_ENV !== "production" ? (
            <p className="error-boundary-detail">
              {this.state.error.message}
            </p>
          ) : null}
          <div className="error-boundary-actions">
            <button type="button" onClick={this.handleRetry}>
              Try again
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
