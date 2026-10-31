import Link from "next/link";
import type { ComplianceOverview } from "@/lib/compliance";

export function AccountSuspended({ compliance }: { compliance: ComplianceOverview }) {
  return (
    <main className="auth-shell">
      <section className="auth-card account-suspended-card">
        <p className="eyebrow">Sending locked</p>
        <h1>{compliance.headline}</h1>
        <p className="muted" style={{ marginTop: 10 }}>
          {compliance.detail}
        </p>
        {compliance.reasonSummary ? (
          <div className="compliance-reason-list" style={{ marginTop: 18 }}>
            <p>{compliance.reasonSummary}</p>
          </div>
        ) : null}
        <div className="link-row" style={{ marginTop: 18, justifyContent: "center" }}>
          <Link href={`mailto:${compliance.supportEmail}`} className="ghost-button">
            Contact support
          </Link>
          <Link href="/dashboard" className="ghost-button">
            Back to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
