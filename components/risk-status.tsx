import type { ComplianceOverview } from "@/lib/compliance";

function getLabel(level: ComplianceOverview["riskLevel"]) {
  if (level === "critical") return "Critical Risk";
  if (level === "high") return "High Risk";
  if (level === "medium") return "Medium Risk";
  return "Low Risk";
}

export function RiskStatus({
  compliance,
  compact = false
}: {
  compliance: Pick<ComplianceOverview, "riskLevel" | "headline" | "detail">;
  compact?: boolean;
}) {
  return (
    <div className={`risk-status risk-status-${compliance.riskLevel}${compact ? " compact" : ""}`}>
      <span className="risk-status-dot" aria-hidden="true" />
      <span className="risk-status-label">{getLabel(compliance.riskLevel)}</span>
      {!compact ? <span className="risk-status-copy">{compliance.headline}</span> : null}
    </div>
  );
}
