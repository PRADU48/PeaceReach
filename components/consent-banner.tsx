"use client";

import { useConsent } from "@/components/consent-provider";

export function ConsentBanner() {
  const { isBannerVisible, acceptAll, acceptEssentialOnly, openPreferences } = useConsent();

  if (!isBannerVisible) {
    return null;
  }

  return (
    <section
      className="consent-banner"
      aria-label="Cookie consent"
      role="dialog"
      aria-modal="false"
    >
      <div className="consent-copy">
        <p className="consent-eyebrow">Privacy controls</p>
        <h2>Choose how PaceReach uses cookies</h2>
        <p>
          Essential cookies stay on because they handle authentication, session continuity, security checks, and rate
          limiting. Analytics is optional.
        </p>
      </div>

      <div className="consent-actions">
        <button type="button" className="ghost-button consent-action-button" onClick={openPreferences}>
          Manage Preferences
        </button>
        <button type="button" className="ghost-button consent-action-button" onClick={acceptEssentialOnly}>
          Essential Only
        </button>
        <button type="button" className="consent-primary-button" onClick={acceptAll}>
          Accept All
        </button>
      </div>
    </section>
  );
}
