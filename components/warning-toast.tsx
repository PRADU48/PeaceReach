"use client";

import Link from "next/link";
import type { ComplianceOverview } from "@/lib/compliance";

export function WarningToast({
  compliance,
  onDismiss
}: {
  compliance: ComplianceOverview;
  onDismiss: () => void;
}) {
  return (
    <aside className="warning-toast" aria-live="polite" aria-atomic="true">
      <div>
        <p className="warning-toast-title">{compliance.headline}</p>
        <p className="warning-toast-copy">{compliance.detail}</p>
      </div>

      <div className="warning-toast-actions">
        <Link href={`mailto:${compliance.supportEmail}`} className="ghost-button">
          Contact support
        </Link>
        <button type="button" className="ghost-button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </aside>
  );
}
