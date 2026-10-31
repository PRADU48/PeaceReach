"use client";

import { useEffect, useMemo, useState } from "react";
import { getSelfServePlans } from "@/lib/plan-availability";
import { formatPlanPrice } from "@/lib/plans";
import Link from "next/link";

export function PlanComparisonModal({
  open,
  onClose,
  highlightReason
}: {
  open: boolean;
  onClose: () => void;
  highlightReason?: string;
}) {
  const plans = useMemo(() => getSelfServePlans(), []);
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Compare plans" onClick={onClose}>
      <section className="card modal-panel" onClick={(event) => event.stopPropagation()}>
        <div className="link-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2>Compare plans</h2>
          <button type="button" className="ghost-button" onClick={onClose}>
            Close
          </button>
        </div>

        {highlightReason ? <p className="warning" style={{ marginBottom: 12 }}>{highlightReason}</p> : null}

        <div className="link-row" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={billing === "monthly" ? "" : "ghost-button"}
            onClick={() => setBilling("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            className={billing === "yearly" ? "" : "ghost-button"}
            onClick={() => setBilling("yearly")}
          >
            Yearly
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Price</th>
                <th>Daily sends</th>
                <th>Inboxes</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((plan) => {
                const price = formatPlanPrice(plan, billing);
                return (
                  <tr key={plan.id}>
                    <td data-label="Plan">{plan.name}</td>
                    <td data-label="Price">
                      {price.display}/mo <span className="muted">({price.billed})</span>
                    </td>
                    <td data-label="Daily sends">{plan.limits.emails_per_day}</td>
                    <td data-label="Inboxes">{plan.limits.inboxes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="muted" style={{ marginTop: 16 }}>
          Upgrade to raise send limits, unlock warmup, and remove trial caps.
        </p>
        <Link href="/payments" className="landing-primary-cta" style={{ display: "inline-block", marginTop: 12 }}>
          Choose a Plan →
        </Link>
      </section>
    </div>
  );
}
