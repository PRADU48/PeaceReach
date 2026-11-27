"use client";

import { useEffect, useRef, useState } from "react";
import { useConsent } from "@/components/consent-provider";
import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";

export function ConsentPreferencesModal() {
  const { consent, isPreferencesOpen, closePreferences, savePreferences, acceptAll, hasHydrated } = useConsent();
  const [analyticsEnabled, setAnalyticsEnabled] = useState(Boolean(consent?.analytics));
  const dialogRef = useRef<HTMLElement | null>(null);

  useDialogAccessibility(Boolean(hasHydrated && isPreferencesOpen), closePreferences, dialogRef);

  useEffect(() => {
    if (isPreferencesOpen) {
      setAnalyticsEnabled(Boolean(consent?.analytics));
    }
  }, [consent?.analytics, isPreferencesOpen]);

  if (!hasHydrated || !isPreferencesOpen) {
    return null;
  }

  return (
    <div className="consent-modal-backdrop" role="presentation" onClick={closePreferences}>
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="consent-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="consent-modal-header">
          <div>
            <p className="consent-eyebrow">Cookie settings</p>
            <h2 id="consent-modal-title">Manage consent preferences</h2>
          </div>
          <button type="button" className="consent-icon-button" aria-label="Close preferences" onClick={closePreferences}>
            ×
          </button>
        </div>

        <div className="consent-modal-section">
          <div>
            <h3>Essential cookies</h3>
            <p>
              Required for authentication, session management, security protections, and rate limiting. These remain
              enabled for the app to function.
            </p>
          </div>
          <span className="consent-status-pill">Always active</span>
        </div>

        <label className="consent-modal-section consent-toggle-row">
          <div>
            <h3>Analytics and tracking</h3>
            <p>Helps measure product usage and performance. Keep this off if you only want essential cookies.</p>
          </div>
          <span className="consent-toggle-wrap">
            <input
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(event) => setAnalyticsEnabled(event.target.checked)}
              aria-label="Enable analytics and tracking cookies"
            />
            <span className="consent-toggle-ui" aria-hidden="true" />
          </span>
        </label>

        <div className="consent-modal-footer">
          <button type="button" className="ghost-button consent-action-button" onClick={() => savePreferences(false)}>
            Essential Only
          </button>
          <button type="button" className="ghost-button consent-action-button" onClick={() => savePreferences(analyticsEnabled)}>
            Save Preferences
          </button>
          <button type="button" className="consent-primary-button" onClick={acceptAll}>
            Accept All
          </button>
        </div>
      </section>
    </div>
  );
}
