"use client";

import { useState } from "react";
import type { DeliverabilityOverview } from "@/lib/deliverability";
import type { DomainHealthReport } from "@/lib/domain-health";
import type { WarmupGuidance } from "@/lib/warmup-guidance";
import { TrialUpgradeBanner } from "@/components/trial-upgrade-banner";
import { ApiErrorFallback } from "@/components/api-error-fallback";

type SuppressionEntry = {
  id: string;
  email: string;
  reason: string;
  source: string;
  createdAt: string;
};

export function DeliverabilityClient({
  initialOverview,
  initialDomainReport,
  initialWarmup,
  trialNearLimit = false,
  warmupEnabled = true
}: {
  initialOverview: DeliverabilityOverview;
  initialDomainReport: DomainHealthReport;
  initialWarmup: WarmupGuidance;
  trialNearLimit?: boolean;
  warmupEnabled?: boolean;
}) {
  const [overview, setOverview] = useState(initialOverview);
  const [domainReport, setDomainReport] = useState(initialDomainReport);
  const [warmup, setWarmup] = useState(initialWarmup);
  const [entries, setEntries] = useState<SuppressionEntry[]>([]);
  const [uploadText, setUploadText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [domainLoading, setDomainLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  async function refreshOverview() {
    try {
      const response = await fetch("/api/deliverability/overview");
      if (response.ok) {
        const data = await response.json();
        setOverview(data.overview);
        setDomainReport(data.domainReport);
        setWarmup(data.warmup);
        setFetchError(null);
      }
    } catch {
      setFetchError("Failed to refresh deliverability data.");
    }
  }

  async function recheckDomain() {
    setDomainLoading(true);
    try {
      const response = await fetch("/api/domain/health");
      if (response.ok) {
        const data = await response.json();
        setDomainReport(data.report);
      }
    } catch {
      setFetchError("Failed to check domain health.");
    }
    setDomainLoading(false);
  }

  async function loadSuppressions() {
    try {
      const response = await fetch("/api/deliverability/suppressions");
      if (response.ok) {
        const data = await response.json();
        setEntries(data.entries || []);
      }
    } catch {
      setFetchError("Failed to load suppressions.");
    }
  }

  async function uploadSuppressions() {
    setLoading(true);
    setStatus(null);

    const emails = uploadText
      .split(/[\n,;]+/)
      .map((value) => value.trim())
      .filter(Boolean);

    try {
      const response = await fetch("/api/deliverability/suppressions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails })
      });

      const data = await response.json().catch(() => ({}));
      setLoading(false);

      if (!response.ok) {
        setStatus(data.error || "Upload failed.");
        return;
      }

      setStatus(`Imported ${data.imported} addresses (${data.skipped} skipped).`);
      setUploadText("");
      await Promise.all([refreshOverview(), loadSuppressions()]);
    } catch {
      setLoading(false);
      setStatus("Network error — please check your connection and try again.");
    }
  }

  const riskClass =
    overview.riskLevel === "high" ? "error" : overview.riskLevel === "medium" ? "warning" : "success";
  const domainClass =
    domainReport.status === "critical" ? "error" : domainReport.status === "warning" ? "warning" : "success";

  return (
    <div style={{ display: "grid", gap: "20px" }}>
      {fetchError ? (
        <ApiErrorFallback message={fetchError} onRetry={() => { setFetchError(null); void refreshOverview(); }} />
      ) : null}
      {overview.trialActive && overview.trialSendLimit ? (
        <TrialUpgradeBanner
          sentToday={overview.sentToday}
          trialLimit={overview.trialSendLimit}
          nearLimit={trialNearLimit}
        />
      ) : null}

      {overview.campaignsPaused ? (
        <section className="warning" style={{ marginBottom: 0 }}>
          <strong>Campaigns paused:</strong> {overview.campaignsPausedReason}
        </section>
      ) : null}

      {/* Operational Cockpit Tier */}
      <section className="cockpit-hero-grid" style={{ marginBottom: 0 }}>
        {/* Tile 1: Sender Reputation & Deliverability Health */}
        <div className="cockpit-card">
          <div className="cockpit-card-head">
            <div>
              <span className="cockpit-pill-tag">Reputation Health</span>
              <h2 className="cockpit-title">Inbox Placement Score</h2>
            </div>
            <span className="cockpit-badge success">
              {Math.round(overview.bounceRate * 100) < 3 ? "Protected" : "Action Needed"}
            </span>
          </div>

          <div className="cockpit-metric-row">
            <div className="cockpit-primary-stat">
              <span className="cockpit-big-num" style={{ color: "var(--primary)" }}>
                {Math.max(20, Math.min(100, Math.round(100 - overview.bounceRate * 200 - overview.complaintRate * 500)))}
              </span>
              <span className="cockpit-big-denom">/100</span>
            </div>
            <div className="cockpit-meta-col">
              <div className="cockpit-meta-item">
                <span className="meta-label">7-Day Bounce Rate:</span>
                <span className="meta-val" style={{ color: overview.bounceRate > 0.05 ? "var(--danger)" : "var(--success)" }}>
                  {Math.round(overview.bounceRate * 100)}%
                  <span className="muted" style={{ marginLeft: 4, fontSize: "0.76rem" }}>
                    (&lt;3% target)
                  </span>
                </span>
              </div>
              <div className="cockpit-meta-item">
                <span className="meta-label">Complaint Rate:</span>
                <span className="meta-val">
                  {Math.round(overview.complaintRate * 1000) / 10}‰
                  <span className="muted" style={{ marginLeft: 4, fontSize: "0.76rem" }}>
                    (&lt;0.1% ceiling)
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="cockpit-footer-note">
            <span className="dot-live" />
            <span>Outreach protected by automated bounce suppression and Google spam guardrails.</span>
          </div>
        </div>

        {/* Tile 2: Velocity & Warmup Allocation */}
        <div className="cockpit-card">
          <div className="cockpit-card-head">
            <div>
              <span className="cockpit-pill-tag">Velocity &amp; Ramp</span>
              <h2 className="cockpit-title">Daily Dispatch Throttle</h2>
            </div>
            <span className="cockpit-badge neutral">{warmup.stageLabel}</span>
          </div>

          <div className="cockpit-metric-row">
            <div className="cockpit-primary-stat">
              <span className="cockpit-big-num">{overview.sentToday}</span>
              <span className="cockpit-big-denom">/ {overview.effectiveDailyCap}</span>
            </div>
            <div className="cockpit-meta-col">
              <div className="cockpit-meta-item">
                <span className="meta-label">Warmup Ramp:</span>
                <span className="meta-val">{warmup.accountRampPercent}% of maximum cap</span>
              </div>
              <div className="cockpit-meta-item">
                <span className="meta-label">Safe Single Launch:</span>
                <span className="meta-val">{warmup.safeLaunchMax} recipients max</span>
              </div>
            </div>
          </div>

          <div className="cockpit-meter-wrap">
            <div className="cockpit-meter-bar">
              <div
                className="cockpit-meter-fill"
                style={{
                  width: `${Math.min(100, (overview.sentToday / (overview.effectiveDailyCap || 1)) * 100)}%`
                }}
              />
            </div>
            <div className="cockpit-meter-labels">
              <span>{Math.max(0, overview.effectiveDailyCap - overview.sentToday)} sends remaining today</span>
              <span>Resets at 00:00 UTC</span>
            </div>
          </div>
        </div>
      </section>

      {/* Secondary 4-Metric Strip */}
      <section className="cockpit-secondary-strip" style={{ marginBottom: 0 }}>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Domain Health</span>
          <div className="pill-metric-row">
            <span className={`pill-val ${domainClass}`}>{domainReport.status}</span>
            <span className="pill-tag">{domainReport.score}/100</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Suppression List</span>
          <div className="pill-metric-row">
            <span className="pill-val">{overview.suppressionCount}</span>
            <span className="pill-tag">Addresses</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Warmup Stage</span>
          <div className="pill-metric-row">
            <span className="pill-val">{warmup.stageLabel}</span>
            <span className="pill-tag">Automated</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Recommended Max</span>
          <div className="pill-metric-row">
            <span className="pill-val">{overview.recommendedDailyMax ?? warmup.recommendedDailyMax}</span>
            <span className="pill-tag">Daily cap</span>
          </div>
        </div>
      </section>

      {/* 7-Day Activity Trends */}
      <section className="card">
        <div className="link-row" style={{ justifyContent: "space-between", marginBottom: "14px" }}>
          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>7-Day Dispatch &amp; Bounce Telemetry</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Daily send volume vs. hard/soft bounces across authorized mailboxes.
            </p>
          </div>
          <button type="button" className="ghost-button" style={{ fontSize: "0.8rem", padding: "4px 10px" }} onClick={refreshOverview}>
            Refresh
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px", marginTop: "8px" }}>
          <div style={{ background: "var(--surface-secondary)", padding: "14px", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-secondary)" }}>Dispatch Volume (Last 7 Days)</span>
              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Target: Steady Volume</span>
            </div>
            {overview.dailyTelemetry && overview.dailyTelemetry.some((item) => item.sent > 0) ? (
              <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 90, padding: "8px 0 4px 0" }}>
                {overview.dailyTelemetry.map((item, i) => (
                  <div key={item.date || i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
                    <div
                      style={{
                        height: `${Math.max(8, Math.min(100, (item.sent / (overview.effectiveDailyCap || 100)) * 100))}%`,
                        width: "100%",
                        maxWidth: 24,
                        borderRadius: "3px 3px 0 0",
                        background: i === overview.dailyTelemetry.length - 1 ? "var(--primary)" : "rgba(128, 20, 43, 0.40)"
                      }}
                      title={`${item.date}: ${item.sent} sent`}
                    />
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4, fontFamily: "var(--font-mono)" }}>
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ height: 90, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
                <span className="muted" style={{ fontSize: "0.82rem" }}>No sends dispatched in the last 7 days</span>
              </div>
            )}
          </div>

          <div style={{ background: "var(--surface-secondary)", padding: "14px", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--text-secondary)" }}>Bounces (Last 7 Days)</span>
              <span style={{ fontSize: "0.78rem", color: "var(--success)" }}>Safe: 0 - 1 per day</span>
            </div>
            {overview.dailyTelemetry && overview.dailyTelemetry.some((item) => item.bounced > 0) ? (
              <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 90, padding: "8px 0 4px 0" }}>
                {overview.dailyTelemetry.map((item, i) => (
                  <div key={item.date || i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
                    <div
                      style={{
                        height: `${Math.max(6, Math.min(100, item.bounced * 35))}%`,
                        width: "100%",
                        maxWidth: 24,
                        borderRadius: "3px 3px 0 0",
                        background: item.bounced > 1 ? "var(--danger)" : "var(--border-strong)"
                      }}
                      title={`${item.date}: ${item.bounced} bounces`}
                    />
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4, fontFamily: "var(--font-mono)" }}>
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ height: 90, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
                <span className="muted" style={{ fontSize: "0.82rem", color: "var(--success)" }}>Zero bounces recorded in the last 7 days</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Domain Authentication Verification Matrix */}
      <section className="card">
        <div className="link-row" style={{ justifyContent: "space-between", marginBottom: "14px", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>DNS Authentication Protocol Matrix</h2>
              <span className={`pill ${domainReport.status === "healthy" ? "pill-burgundy" : ""}`}>
                Score {domainReport.score}/100
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Domain: <strong>{domainReport.domain || "No sending domain configured"}</strong> · Verifies compliance with Google/Yahoo sender standards.
            </p>
          </div>
          <button
            type="button"
            className="ghost-button"
            style={{ fontSize: "0.82rem", padding: "5px 12px" }}
            disabled={domainLoading}
            onClick={recheckDomain}
          >
            {domainLoading ? "Checking DNS records…" : "Recheck DNS"}
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: "22%" }}>Protocol</th>
                <th style={{ width: "26%" }}>Authentication Standard</th>
                <th style={{ width: "18%" }}>Status</th>
                <th>Recommendation</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ fontWeight: 600 }}>SPF (Sender Policy)</td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>v=spf1 include:... ~all</td>
                <td>
                  <span className={`status ${domainReport.spf ? "COMPLETED" : "FAILED"}`}>
                    {domainReport.spf ? "Verified (Pass)" : "Missing"}
                  </span>
                </td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  {domainReport.spf ? "Authorized sending hosts verified" : "Add TXT record for SPF in DNS registrar"}
                </td>
              </tr>
              <tr>
                <td style={{ fontWeight: 600 }}>DKIM (Cryptographic Sign)</td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>2048-bit RSA Public Key</td>
                <td>
                  <span className={`status ${domainReport.dkim ? "COMPLETED" : "FAILED"}`}>
                    {domainReport.dkim ? "Verified (Pass)" : "Missing"}
                  </span>
                </td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  {domainReport.dkim ? "Cryptographic signatures active on outbound mail" : "Publish DKIM selector record"}
                </td>
              </tr>
              <tr>
                <td style={{ fontWeight: 600 }}>DMARC Policy</td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>v=DMARC1; p=none / quarantine</td>
                <td>
                  <span className={`status ${domainReport.dmarc ? "COMPLETED" : "FAILED"}`}>
                    {domainReport.dmarc ? "Verified (Pass)" : "Missing"}
                  </span>
                </td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  {domainReport.dmarc ? "Alignment policy configured" : "Publish _dmarc TXT record in DNS"}
                </td>
              </tr>
              <tr>
                <td style={{ fontWeight: 600 }}>SMTP Alignment</td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>From domain matches SMTP domain</td>
                <td>
                  <span className={`status ${domainReport.smtpDomainMatch ? "COMPLETED" : "FAILED"}`}>
                    {domainReport.smtpDomainMatch ? "Aligned" : "Unaligned"}
                  </span>
                </td>
                <td style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  {domainReport.smtpDomainMatch ? "Header From matches envelope" : "Configure matching custom domain"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {domainReport.disclaimer && (
          <p className="muted" style={{ marginTop: "10px", fontSize: "0.78rem" }}>
            {domainReport.disclaimer}
          </p>
        )}
      </section>

      {/* Warmup & Safe Sending Guidance */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", gap: "20px" }}>
        {warmupEnabled && (
          <section className="card">
            <h2 style={{ fontSize: "1.1rem", marginBottom: 6 }}>Warmup &amp; Ramp Guidance</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span className="pill pill-burgundy">{warmup.stageLabel}</span>
              <span className="muted" style={{ fontSize: "0.84rem" }}>
                Recommended: <strong>{warmup.recommendedDailyMax} sends</strong>
              </span>
            </div>
            <p className="muted" style={{ fontSize: "0.88rem" }}>
              Safe single launch size: <strong>{warmup.safeLaunchMax} recipients</strong>. PaceReach paces dispatch to prevent spam flags.
            </p>
            {warmup.warnings.length > 0 ? (
              <div className="warning" style={{ marginTop: 10, padding: "8px 12px" }}>
                {warmup.warnings.map((warning) => (
                  <p key={warning} style={{ margin: 0, fontSize: "0.84rem" }}>{warning}</p>
                ))}
              </div>
            ) : null}
            <ul style={{ marginTop: 10, paddingLeft: 18, fontSize: "0.86rem" }}>
              {warmup.recommendations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2 style={{ fontSize: "1.1rem", marginBottom: 6 }}>Deliverability Recommendations</h2>
          {overview.recommendations.length === 0 ? (
            <p className="muted" style={{ fontSize: "0.88rem" }}>No active alerts. Keep volume steady and monitor bounce trends.</p>
          ) : (
            <ul style={{ paddingLeft: 18, fontSize: "0.86rem" }}>
              {overview.recommendations.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          <p className="muted" style={{ marginTop: 12, fontSize: "0.78rem" }}>
            {overview.disclaimer}
          </p>
        </section>
      </div>

      {overview.warnings.length > 0 ? (
        <section className={riskClass}>
          <p style={{ fontWeight: 600, marginBottom: 6 }}>Deliverability Warnings</p>
          <ul style={{ paddingLeft: 18 }}>
            {overview.warnings.map((warning) => (
              <li key={warning} style={{ fontSize: "0.86rem" }}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Suppression List Management */}
      <section className="card">
        <h2 style={{ fontSize: "1.15rem", marginBottom: 4 }}>Suppression List Management</h2>
        <p className="muted" style={{ marginBottom: 12, fontSize: "0.86rem" }}>
          Paste emails separated by commas or new lines. Suppressed addresses are automatically blocked across all campaigns before send.
        </p>
        <textarea
          value={uploadText}
          onChange={(event) => setUploadText(event.target.value)}
          rows={4}
          placeholder="lead@company.com, prospect@domain.io"
          aria-label="Suppression email list"
          style={{ width: "100%", marginBottom: 10 }}
        />
        <div className="link-row" style={{ gap: 10 }}>
          <button type="button" className="primary-button" disabled={loading} onClick={uploadSuppressions}>
            {loading ? "Uploading…" : "Upload Suppressions"}
          </button>
          <button type="button" className="ghost-button" onClick={loadSuppressions}>
            View Recent Suppressions
          </button>
        </div>
        {status ? <p className="muted" style={{ marginTop: 8, fontSize: "0.84rem" }}>{status}</p> : null}

        {entries.length > 0 ? (
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Reason</th>
                  <th>Source</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td style={{ fontWeight: 600 }}>{entry.email}</td>
                    <td>{entry.reason}</td>
                    <td>{entry.source}</td>
                    <td suppressHydrationWarning>{new Date(entry.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
