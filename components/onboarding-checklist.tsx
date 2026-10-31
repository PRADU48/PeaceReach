"use client";

import Link from "next/link";
import type { OnboardingProgress } from "@/lib/onboarding-progress";

export function OnboardingChecklist({
  initialProgress,
  compact = false
}: {
  initialProgress: OnboardingProgress;
  compact?: boolean;
}) {
  if (initialProgress.allComplete) {
    return null;
  }

  const percent = Math.round((initialProgress.completedCount / initialProgress.totalCount) * 100);

  return (
    <section className="onboarding-card" role="region" aria-label="Activation checklist">
      {/* Header */}
      <div className="onboarding-card-header">
        <div className="onboarding-header-left">
          <div className="onboarding-header-title-row">
            <div className="onboarding-sparkle-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </div>
            <h2 className="onboarding-title">Activation Checklist</h2>
            <span className="onboarding-step-count">
              {initialProgress.completedCount}/{initialProgress.totalCount} completed
            </span>
          </div>
          <p className="onboarding-subtitle">
            Essential milestones before high-volume sending.
            <span className="onboarding-time-estimate"> ~5 mins to first send</span>
          </p>
        </div>

        <div className="onboarding-header-right">
          <div className="onboarding-progress-pill">
            <span className="onboarding-percent-text">{percent}%</span>
            <div className="onboarding-progress-track">
              <div
                className="onboarding-progress-fill"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Steps List */}
      <div className="onboarding-steps-list">
        {initialProgress.steps.map((step, index) => {
          const stepNumber = index + 1;
          return (
            <Link
              key={step.id}
              href={step.href}
              className={`onboarding-step-item ${step.complete ? "is-complete" : "is-pending"}`}
            >
              <div className="onboarding-step-indicator">
                {step.complete ? (
                  <span className="onboarding-check-badge" aria-label="Completed">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                ) : (
                  <span className="onboarding-number-badge" aria-label={`Step ${stepNumber}`}>
                    {stepNumber}
                  </span>
                )}
              </div>

              <div className="onboarding-step-body">
                <div className="onboarding-step-title-row">
                  <span className="onboarding-step-title">{step.title}</span>
                  {step.complete ? (
                    <span className="onboarding-badge-completed">Completed</span>
                  ) : (
                    <span className="onboarding-badge-action">Start →</span>
                  )}
                </div>
                {!compact && step.description ? (
                  <p className="onboarding-step-desc">{step.description}</p>
                ) : null}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
