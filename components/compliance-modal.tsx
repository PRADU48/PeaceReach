"use client";

import { useRef } from "react";
import Link from "next/link";
import type { ComplianceOverview } from "@/lib/compliance";
import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";

export function ComplianceModal({
  compliance,
  onClose
}: {
  compliance: ComplianceOverview;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogAccessibility(true, onClose, dialogRef);

  return (
    <div className="compliance-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="compliance-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="compliance-modal-title"
        aria-describedby="compliance-modal-copy"
        onClick={(event) => event.stopPropagation()}
      >
        <p className="eyebrow">Account review</p>
        <h2 id="compliance-modal-title">{compliance.headline}</h2>
        <p id="compliance-modal-copy" className="muted">
          {compliance.detail}
        </p>
        {compliance.reasonSummary ? (
          <div className="compliance-reason-list" aria-label="Restriction reasons">
            <p>{compliance.reasonSummary}</p>
          </div>
        ) : null}
        <div className="link-row" style={{ marginTop: 18 }}>
          <Link href={`mailto:${compliance.supportEmail}`} className="ghost-button">
            Appeal or contact support
          </Link>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
