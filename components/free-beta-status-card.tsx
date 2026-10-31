import React from "react";
import Link from "next/link";

type FreeBetaStatusCardProps = {
  planType: "lite" | "starter";
  seatType: "public" | "founder";
  expiresAt: Date | string | null;
  dailySendCap: number;
  gmailCount: number;
  isLaunchBlocked: boolean;
};

export function FreeBetaStatusCard({
  planType,
  seatType,
  expiresAt,
  dailySendCap,
  gmailCount,
  isLaunchBlocked,
}: FreeBetaStatusCardProps) {
  const expiryDate = expiresAt ? new Date(expiresAt) : null;
  const daysRemaining = expiryDate
    ? Math.max(0, Math.ceil((expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : 0;

  return (
    <section
      className="card free-beta-status-card"
      style={{
        borderLeft: "4px solid var(--primary)",
        marginBottom: "24px"
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span className="pill pill-burgundy" style={{ fontWeight: 700 }}>
            Free Beta Access
          </span>
          <span
            style={{
              fontSize: "0.85rem",
              color: daysRemaining <= 15 ? "var(--warning)" : "var(--success)",
              fontWeight: 600,
            }}
          >
            {daysRemaining} Days Remaining
          </span>
        </div>

        <Link
          href="/payments"
          className="ghost-button"
          style={{
            fontSize: "0.84rem",
            padding: "6px 12px",
          }}
        >
          View Paid Plans →
        </Link>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: "14px",
        }}
      >
        <div style={{ padding: "12px 14px", borderRadius: "var(--radius)", background: "var(--surface-secondary)" }}>
          <p className="muted" style={{ margin: 0, fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}>
            Seat Allocation
          </p>
          <span style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--text)", display: "block", marginTop: "4px" }}>
            {seatType === "founder" ? "Founder Seat" : "Public Beta Seat"}
          </span>
        </div>

        <div style={{ padding: "12px 14px", borderRadius: "var(--radius)", background: "var(--surface-secondary)" }}>
          <p className="muted" style={{ margin: 0, fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}>
            Entitled Plan
          </p>
          <span
            style={{
              fontSize: "1.05rem",
              fontWeight: 700,
              color: "var(--text)",
              display: "block",
              marginTop: "4px",
              textTransform: "capitalize",
            }}
          >
            {planType}
          </span>
        </div>

        <div style={{ padding: "12px 14px", borderRadius: "var(--radius)", background: "var(--surface-secondary)" }}>
          <p className="muted" style={{ margin: 0, fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}>
            Beta Daily Cap
          </p>
          <span style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--primary)", display: "block", marginTop: "4px" }}>
            {dailySendCap} sends/day
          </span>
        </div>

        <div style={{ padding: "12px 14px", borderRadius: "var(--radius)", background: "var(--surface-secondary)" }}>
          <p className="muted" style={{ margin: 0, fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}>
            Gmail Status
          </p>
          <span
            style={{
              fontSize: "1.05rem",
              fontWeight: 700,
              color: isLaunchBlocked ? "var(--error)" : "var(--success)",
              display: "block",
              marginTop: "4px",
            }}
          >
            {isLaunchBlocked ? "Action Required" : `${gmailCount} Connected`}
          </span>
        </div>
      </div>
    </section>
  );
}
