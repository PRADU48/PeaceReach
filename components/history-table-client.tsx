"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "pacereach_hidden_history_campaign_ids_v1";

type HistoryCampaign = {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  stats?: {
    blockedReason?: string | null;
  } | undefined;
  _count: {
    recipients: number;
    emailLogs: number;
  };
};

function readHiddenIds() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function writeHiddenIds(ids: string[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDate(value: Date | string) {
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

export function HistoryTableClient({ campaigns }: { campaigns: HistoryCampaign[] }) {
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setHiddenIds(readHiddenIds());
  }, []);

  const visibleCampaigns = useMemo(
    () => campaigns.filter((campaign) => !hiddenIds.includes(campaign.id)),
    [campaigns, hiddenIds]
  );

  function hideVisibleHistory() {
    const ok = window.confirm(
      "Clear this history only on this device? Server data, sending limits, dashboard metrics, and campaign records will stay unchanged."
    );
    if (!ok) {
      return;
    }

    const nextHiddenIds = Array.from(new Set([...hiddenIds, ...visibleCampaigns.map((campaign) => campaign.id)]));
    setHiddenIds(nextHiddenIds);
    writeHiddenIds(nextHiddenIds);
    setMessage("History hidden on this device only. Server records and limits are unchanged.");
  }

  function restoreHiddenHistory() {
    setHiddenIds([]);
    window.localStorage.removeItem(STORAGE_KEY);
    setMessage("History view restored.");
  }

  return (
    <div>
      <div className="link-row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>All Sequences</h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
            Showing {visibleCampaigns.length} sequence{visibleCampaigns.length === 1 ? "" : "s"}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {message && <span className="muted" style={{ fontSize: "0.8rem" }}>{message}</span>}
          {visibleCampaigns.length > 0 && (
            <button
              type="button"
              className="ghost-button"
              style={{ fontSize: "0.8rem", padding: "4px 10px" }}
              onClick={hideVisibleHistory}
            >
              Clear View
            </button>
          )}
          {hiddenIds.length > 0 && (
            <button
              type="button"
              className="ghost-button"
              style={{ fontSize: "0.8rem", padding: "4px 10px" }}
              onClick={restoreHiddenHistory}
            >
              Restore All
            </button>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: "35%" }}>Campaign Name</th>
              <th>Status</th>
              <th>Recipients</th>
              <th>Logs</th>
              <th>Created</th>
              <th style={{ textAlign: "right" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleCampaigns.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "36px 16px" }}>
                  <div style={{ maxWidth: 400, margin: "0 auto", textAlign: "center" }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: "50%",
                        background: "var(--surface-secondary)",
                        border: "1px solid var(--border)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "1.3rem",
                        marginBottom: 10,
                        color: "var(--text-muted)"
                      }}
                    >
                      ✉️
                    </div>
                    <h3 style={{ fontSize: "1.05rem", marginBottom: 4 }}>No campaigns in this view</h3>
                    <p className="muted" style={{ fontSize: "0.86rem", marginBottom: 14 }}>
                      Launch a cold outreach sequence with custom pacing, recipient variables, and spam protection.
                    </p>
                    <Link href="/campaigns/new" className="primary-button">
                      Create Campaign →
                    </Link>
                  </div>
                </td>
              </tr>
            ) : null}

            {visibleCampaigns.map((campaign) => {
              const statusClass =
                campaign.status === "COMPLETED"
                  ? "COMPLETED"
                  : campaign.status === "RUNNING"
                  ? "RUNNING"
                  : campaign.status === "SCHEDULED"
                  ? "SCHEDULED"
                  : "DRAFT";

              return (
                <tr key={campaign.id}>
                  <td data-label="Campaign Name">
                    <Link
                      href={`/campaigns/${campaign.id}`}
                      style={{ fontWeight: 600, color: "var(--text)", textDecoration: "none" }}
                    >
                      {campaign.name}
                    </Link>
                    {campaign.stats?.blockedReason ? (
                      <p className="muted" style={{ marginTop: 2, fontSize: "0.78rem", color: "var(--warning)" }}>
                        ⚠️ {campaign.stats.blockedReason}
                      </p>
                    ) : null}
                  </td>
                  <td data-label="Status">
                    <span className={`status ${statusClass}`}>{campaign.status}</span>
                  </td>
                  <td data-label="Recipients" style={{ fontWeight: 550 }}>
                    {campaign._count.recipients.toLocaleString()}
                  </td>
                  <td data-label="Logs" style={{ color: "var(--text-secondary)" }}>
                    {campaign._count.emailLogs.toLocaleString()}
                  </td>
                  <td data-label="Created" suppressHydrationWarning style={{ color: "var(--text-muted)", fontSize: "0.84rem" }}>
                    {formatShortDate(campaign.createdAt)}
                  </td>
                  <td data-label="Action" style={{ textAlign: "right" }}>
                    <Link
                      href={`/campaigns/${campaign.id}`}
                      className="ghost-button"
                      style={{ padding: "4px 10px", fontSize: "0.8rem" }}
                    >
                      Details →
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
