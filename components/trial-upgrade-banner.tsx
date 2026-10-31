"use client";

import { useState } from "react";
import { PlanComparisonModal } from "@/components/plan-comparison-modal";

export function TrialUpgradeBanner({
  sentToday,
  trialLimit,
  nearLimit
}: {
  sentToday: number;
  trialLimit: number;
  nearLimit: boolean;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const remaining = Math.max(0, trialLimit - sentToday);
  const percentUsed = Math.min(100, (sentToday / trialLimit) * 100);

  return (
    <>
      <section className={nearLimit ? "warning" : "card"} style={{ marginBottom: 20 }}>
        <div className="link-row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div className="flex justify-between items-end mb-2">
              <p className="font-semibold text-lg">Trial Usage</p>
              <p className="text-sm font-medium">
                {sentToday} / {trialLimit} sends used
              </p>
            </div>
            
            <div className="progress-bar-container" style={{ marginBottom: 12 }}>
              <div 
                className={`progress-bar-fill ${percentUsed > 90 ? 'danger' : percentUsed > 75 ? 'warning' : ''}`} 
                style={{ width: `${percentUsed}%` }}
              ></div>
            </div>
            
            {nearLimit ? (
              <p className="text-sm mt-2" style={{ color: "var(--danger)", fontWeight: 600 }}>
                You&apos;re getting close to your daily limit. Upgrade to unlock full sending capacity and advanced deliverability tools.
              </p>
            ) : (
              <p className="muted text-sm mt-2">
                You have {remaining} sends left today. Ready to scale? See what you unlock.
              </p>
            )}
          </div>
          <div style={{ marginLeft: "16px", flexShrink: 0, marginTop: "8px" }}>
            <button type="button" className={nearLimit ? "landing-primary-cta" : "ghost-button"} onClick={() => setModalOpen(true)} aria-label="Compare available plans">
              {nearLimit ? "Upgrade to Unlock →" : "See Paid Plans →"}
            </button>
          </div>
        </div>
      </section>
      <PlanComparisonModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        highlightReason={
          nearLimit ? "Your trial send volume is almost exhausted for today." : "Unlock higher limits with a paid plan."
        }
      />
    </>
  );
}

