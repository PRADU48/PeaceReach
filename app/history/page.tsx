import type { Metadata } from "next";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { getUserCampaignSummaries } from "@/lib/campaign-store";
import { HistoryTableClient } from "@/components/history-table-client";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";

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

export default async function HistoryPage() {
  const { user } = await requireProtectedPageUser({
    nextPath: "/history",
    requirePlan: true
  });

  try {
    const campaigns: HistoryCampaign[] = (await getUserCampaignSummaries(user.id)) as HistoryCampaign[];

    const totalCampaigns = campaigns.length;
    const activeCampaigns = campaigns.filter(c => c.status === "RUNNING" || c.status === "SCHEDULED").length;
    const completedCampaigns = campaigns.filter(c => c.status === "COMPLETED").length;
    const totalRecipients = campaigns.reduce((acc, c) => acc + (c._count.recipients || 0), 0);

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        <div className="page-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span className="pill pill-burgundy">Campaign Operations</span>
            </div>
            <h1 className="page-title">
              Campaign Management
            </h1>
            <p className="page-subtitle">
              Track dispatch sequences, recipient volume, and real-time execution status across all connected inboxes.
            </p>
          </div>
          <div className="page-header-actions">
            <Link href="/campaigns/new" className="primary-button">
              + New Campaign
            </Link>
          </div>
        </div>

        <section className="cockpit-secondary-strip">
          <div className="cockpit-stat-pill">
            <span className="pill-label">Total Sequences</span>
            <div className="pill-metric-row">
              <span className="pill-val">{totalCampaigns}</span>
              <span className="pill-tag">Created</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Active / Scheduled</span>
            <div className="pill-metric-row">
              <span className="pill-val" style={{ color: activeCampaigns > 0 ? "var(--success)" : "inherit" }}>
                {activeCampaigns}
              </span>
              <span className="pill-tag">In flight</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Completed</span>
            <div className="pill-metric-row">
              <span className="pill-val">{completedCampaigns}</span>
              <span className="pill-tag">Delivered</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Audience Reached</span>
            <div className="pill-metric-row">
              <span className="pill-val">{totalRecipients}</span>
              <span className="pill-tag">Contacts</span>
            </div>
          </div>
        </section>

        <section className="card">
          <HistoryTableClient campaigns={campaigns} />
        </section>
      </main>
    );
  } catch (error) {
    console.error("History page error:", error);
    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />
        <section className="error-boundary-fallback" role="alert">
          <h2>History Unavailable</h2>
          <p className="muted" style={{ marginTop: 8 }}>Unable to load your campaign history. Please try refreshing the page.</p>
          <p className="error-boundary-detail">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
        </section>
      </main>
    );
  }
}

export const metadata: Metadata = createPageMetadata({
  title: "Campaign History",
  description: "Review previous PaceReach campaigns, logs, and delivery results.",
  path: "/history",
  noIndex: true
});
