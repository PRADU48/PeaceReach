"use client";

import React from "react";

/**
 * Lightweight inline form error display.
 * Renders nothing when error is null/empty — safe to always include in forms.
 */
export const FormError = React.memo(function FormError({ error }: { error: string | null | undefined }) {
  if (!error) return null;

  return (
    <div className="error" role="alert" aria-live="polite">
      {error}
    </div>
  );
});

/**
 * Inline success message — mirrors FormError for positive feedback.
 */
export const FormSuccess = React.memo(function FormSuccess({ message }: { message: string | null | undefined }) {
  if (!message) return null;

  return (
    <div className="success" role="status" aria-live="polite">
      {message}
    </div>
  );
});
