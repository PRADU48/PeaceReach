import Link from "next/link";
import { requireProtectedPageUser } from "@/lib/page-auth";
import { AppNav } from "@/components/app-nav";
import { LaunchButton } from "@/components/launch-button";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { getUserCampaignSummaries, getUserDashboardStats } from "@/lib/campaign-store";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import type { Metadata } from "next";
import { RiskStatus } from "@/components/risk-status";
import { createPageMetadata } from "@/lib/metadata";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { getOnboardingProgress } from "@/lib/onboarding-progress";
import { TrialUpgradeBanner } from "@/components/trial-upgrade-banner";
import { getTrialUsageState, getTrialSendLimit } from "@/lib/trial";
import { countSentEmailLogsForUser } from "@/lib/local-store";
import { startOfUtcDay } from "@/lib/date";
import { decryptValue } from "@/lib/crypto";
import { resolveEntitlement } from "@/lib/entitlement-resolver";

export const metadata: Metadata = createPageMetadata({
  title: "Dashboard",
  description: "Track inbox health, campaign performance, and deliverability risk from one clean dashboard.",
  path: "/dashboard",
  noIndex: true
});

type DashboardCampaign = {
  id: string;
  name: string;
  status: string;
  scheduledAt: Date | null;
  _count: {
    recipients: number;
    emailJobs: number;
  };
  stats: {
    sent: number;
    failed: number;
    done: number;
    percent: number;
    blockedReason?: string | null;
  };
};

function formatDate(value: Date | null) {
  if (!value) {
    return "—";
  }
  return value.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getRiskLabel(score: number) {
  if (score >= 75) return { label: "Low", className: "success" };
  if (score >= 55) return { label: "Medium", className: "warning" };
  return { label: "High", className: "error" };
}

export default async function DashboardPage() {
  const { user, compliance } = await requireProtectedPageUser({
    nextPath: "/dashboard",
    requirePlan: true
  });

  try {
    const entitlement = await resolveEntitlement(user.id);
    if (!entitlement.hasAccess) {
      throw new Error("An active plan is required.");
    }

    const plan = getPlanById(entitlement.planId);
    if (!plan) {
      throw new Error("An active plan is required.");
    }

    const [campaigns, dashboardStats, smtp, onboardingProgress, sentToday] = await Promise.all([
      getUserCampaignSummaries(user.id, 15),
      getUserDashboardStats(user.id),
      listSmtpAccountsByUserId(user.id),
      getOnboardingProgress(user),
      countSentEmailLogsForUser(user.id, startOfUtcDay())
    ]);

    const trialUsage = getTrialUsageState(sentToday, user);
    const trialLimit = getTrialSendLimit(user);

    const planLimits = getPlanUsageLimits(plan);
    const activeInboxes = smtp.filter((a) => a.host !== "resend" && a.host !== "pacereach-resend");
    const hasInboxes = activeInboxes.length > 0;
    const healthyInboxes = activeInboxes.filter((a) => {
      if (a.host === "gmail" || a.host === "gmail-api") {
        try {
          const decrypted = decryptValue(a.encryptedPassword);
          const payload = JSON.parse(decrypted);
          if (payload.status === "reconnect_required" || payload.status === "disconnected") {
            return false;
          }
          if (!payload.refreshToken) {
            return false;
          }
          return true;
        } catch {
          return false;
        }
      }
      return Boolean(a.host && a.username && a.encryptedPassword);
    });

    const inboxCount = healthyInboxes.length;
    const isLaunchBlocked = !hasInboxes || healthyInboxes.length === 0;
    const typedCampaigns: DashboardCampaign[] = campaigns as DashboardCampaign[];
    const totals = typedCampaigns.reduce(
      (acc, campaign) => {
        acc.jobs += campaign._count.emailJobs;
        acc.sent += campaign.stats.sent;
        acc.failed += campaign.stats.failed;
        return acc;
      },
      { jobs: 0, sent: 0, failed: 0 }
    );

    const completionBase = Math.max(1, totals.sent + totals.failed);
    const bounceRate = Math.round((totals.failed / completionBase) * 100);
    const deliverabilityScore = Math.max(20, 100 - bounceRate * 2 - Math.min(25, dashboardStats.runningCount * 4));
    const risk = getRiskLabel(deliverabilityScore);

    const dailyCap = plan.limits.emails_per_day;
    const volumeUsage = Math.min(100, Math.round((dashboardStats.sentToday / dailyCap) * 100));

    const userFirstName = user.email.split("@")[0] || "there";

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        {/* Dashboard Top Header & Quick Actions */}
        <header className="page-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <span className="pill pill-burgundy" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span className="dot-live" />
                Telemetry Online
              </span>
              <span className="pill" style={{ textTransform: "capitalize", fontWeight: 600 }}>
                {plan.name} Tier
              </span>
            </div>
            <h1 className="page-title">
              Workspace Overview
            </h1>
            <p className="page-subtitle">
              Welcome back, <strong style={{ color: "var(--text)" }}>{userFirstName}</strong>. Monitor real-time inbox placement signals, dispatch pacing, and sequence performance.
            </p>
          </div>

          <div className="page-header-actions">
            {hasInboxes && healthyInboxes.length > 0 ? (
              <Link href="/deliverability" className="ghost-button" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                Audit Signals
              </Link>
            ) : null}
            <Link href="/campaigns/new" className="primary-button" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              New Campaign
            </Link>
          </div>
        </header>

        {/* Onboarding Checklist & Trial Banner */}
        <OnboardingChecklist initialProgress={onboardingProgress} compact />

        {trialLimit ? (
          <TrialUpgradeBanner sentToday={sentToday} trialLimit={trialLimit} nearLimit={trialUsage.nearLimit} />
        ) : null}

        {/* Mailbox Operational Alert Banners */}
        {!hasInboxes ? (
          <section className="dashboard-alert-banner warning" role="alert" aria-label="Mailbox Disconnected">
            <div className="dashboard-alert-content">
              <div className="dashboard-alert-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
              <div className="dashboard-alert-text">
                <h4>Mailbox Disconnected</h4>
                <p>Connect your Google Workspace or Gmail account to begin dispatching campaigns with automated warmup and deliverability checks.</p>
              </div>
            </div>
            <Link href="/inboxes" className="primary-button" style={{ flexShrink: 0, padding: "8px 16px", fontSize: "0.85rem" }}>
              Connect Mailbox →
            </Link>
          </section>
        ) : healthyInboxes.length === 0 ? (
          <section className="dashboard-alert-banner warning" role="alert" aria-label="Mailbox Reconnection Required">
            <div className="dashboard-alert-content">
              <div className="dashboard-alert-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
                </svg>
              </div>
              <div className="dashboard-alert-text">
                <h4>Mailbox Configuration Required</h4>
                <p>Your connected mailbox requires attention before scheduled campaigns can resume dispatching.</p>
              </div>
            </div>
            <Link href="/inboxes" className="primary-button" style={{ flexShrink: 0, padding: "8px 16px", fontSize: "0.85rem" }}>
              Manage Mailboxes →
            </Link>
          </section>
        ) : null}

        {/* Compliance Summary Notice */}
        {compliance ? (
          <section className={`card compliance-summary compliance-${compliance.enforcementLevel}`} style={{ marginBottom: 20 }}>
            <div className="link-row" style={{ justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
              <div>
                <RiskStatus compliance={compliance} />
                <p className="muted" style={{ marginTop: 6 }}>
                  {compliance.detail}
                </p>
              </div>
              <a href={`mailto:${compliance.supportEmail}`} className="ghost-button">
                Appeal or Contact Support
              </a>
            </div>
          </section>
        ) : null}

        {/* Deliverability & Volume Cockpit Hero */}
        <section className="cockpit-hero-grid" aria-label="Deliverability & Sending Cockpit">
          {/* Tile 1: Deliverability Reputation */}
          <article className="cockpit-card">
            <div>
              <div className="cockpit-card-head">
                <div>
                  <div className="cockpit-tag-group">
                    <span className="cockpit-pill-tag">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                      Placement Telemetry
                    </span>
                  </div>
                  <h2 className="cockpit-title">Reputation Score</h2>
                </div>
                <span className={`cockpit-badge ${risk.className === "success" ? "success" : risk.className === "warning" ? "warning" : "neutral"}`}>
                  ● {risk.label} Risk
                </span>
              </div>

              <div className="cockpit-metric-row">
                <div className="cockpit-primary-stat">
                  <span
                    className="cockpit-big-num"
                    style={{
                      color:
                        risk.className === "success"
                          ? "var(--success)"
                          : risk.className === "warning"
                          ? "var(--warning)"
                          : "var(--error)"
                    }}
                  >
                    {deliverabilityScore}
                  </span>
                  <span className="cockpit-big-denom">/100</span>
                </div>
                <div className="cockpit-meta-col">
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Bounce Rate</span>
                    <span className="meta-val" style={{ color: bounceRate > 8 ? "var(--error)" : "var(--text)" }}>
                      {bounceRate}%
                    </span>
                  </div>
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Spam Triggers</span>
                    <span className="meta-val" style={{ color: (compliance?.triggerCodes?.length ?? 0) > 0 ? "var(--error)" : "var(--success)" }}>
                      {(compliance?.triggerCodes?.length ?? 0) === 0 ? "0 Detected" : `${compliance!.triggerCodes.length} Active`}
                    </span>
                  </div>
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Mailbox Health</span>
                    <span className="meta-val">
                      {healthyInboxes.length} Active
                    </span>
                  </div>
                </div>
              </div>

              <div className="cockpit-meter-wrap">
                <div className="cockpit-meter-bar">
                  <div
                    className="cockpit-meter-fill"
                    style={{
                      width: `${deliverabilityScore}%`,
                      background:
                        risk.className === "success"
                          ? "var(--success)"
                          : risk.className === "warning"
                          ? "var(--warning)"
                          : "var(--error)"
                    }}
                  />
                </div>
                <div className="cockpit-meter-labels">
                  <span>0 (Critical)</span>
                  <span>100 (Optimal)</span>
                </div>
              </div>
            </div>

            <div className="cockpit-footer-note">
              <span className="dot-live" />
              <span>{bounceRate > 8 ? "Elevated bounce risk — verify recipient list" : "Mailbox placement signals are optimal for primary inbox delivery"}</span>
              <Link href="/deliverability" className="cockpit-action-link">
                Audit Signals →
              </Link>
            </div>
          </article>

          {/* Tile 2: Daily Capacity Meter */}
          <article className="cockpit-card">
            <div>
              <div className="cockpit-card-head">
                <div>
                  <div className="cockpit-tag-group">
                    <span className="cockpit-pill-tag">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                      </svg>
                      Dispatch Allocation
                    </span>
                  </div>
                  <h2 className="cockpit-title">Sends Dispatched Today</h2>
                </div>
                <span className={`cockpit-badge ${hasInboxes && healthyInboxes.length > 0 ? "success" : "warning"}`}>
                  ● {inboxCount} Connected
                </span>
              </div>

              <div className="cockpit-metric-row">
                <div className="cockpit-primary-stat">
                  <span className="cockpit-big-num">
                    {dashboardStats.sentToday.toLocaleString()}
                  </span>
                  <span className="cockpit-big-denom">/ {dailyCap.toLocaleString()} daily cap</span>
                </div>
                <div className="cockpit-meta-col">
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Volume Used</span>
                    <span className="meta-val">{volumeUsage}%</span>
                  </div>
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Inboxes Used</span>
                    <span className="meta-val">{inboxCount} of {planLimits.smtpInboxLimit}</span>
                  </div>
                  <div className="cockpit-meta-item">
                    <span className="meta-label">Daily Reset</span>
                    <span className="meta-val">00:00 UTC</span>
                  </div>
                </div>
              </div>

              <div className="cockpit-meter-wrap">
                <div className="cockpit-meter-bar">
                  <div
                    className="cockpit-meter-fill"
                    style={{
                      width: `${volumeUsage}%`,
                      background: volumeUsage > 90 ? "var(--error)" : "var(--primary)"
                    }}
                  />
                </div>
                <div className="cockpit-meter-labels">
                  <span>0 sent</span>
                  <span>{dailyCap.toLocaleString()} cap</span>
                </div>
              </div>
            </div>

            <div className="cockpit-footer-note">
              <span>{Math.max(0, dailyCap - dashboardStats.sentToday).toLocaleString()} sends remaining today</span>
              <Link href="/inboxes" className="cockpit-action-link">
                Manage Inboxes →
              </Link>
            </div>
          </article>
        </section>

        {/* Secondary Operational Counters Strip */}
        <section className="cockpit-secondary-strip" aria-label="Secondary Operational Metrics">
          <div className="cockpit-stat-pill">
            <div className="cockpit-stat-pill-top">
              <span className="cockpit-stat-pill-label">Active Sequences</span>
              <div className="cockpit-stat-pill-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              </div>
            </div>
            <div className="pill-metric-row">
              <span className="cockpit-stat-pill-value" style={{ display: "flex", alignItems: "center", gap: 7 }}>
                {dashboardStats.runningCount > 0 ? (
                  <span className="dot-live" />
                ) : null}
                {dashboardStats.runningCount}
              </span>
              <span className="pill-tag">{dashboardStats.runningCount > 0 ? "Dispatching" : "All idle"}</span>
            </div>
          </div>

          <div className="cockpit-stat-pill">
            <div className="cockpit-stat-pill-top">
              <span className="cockpit-stat-pill-label">Sent This Month</span>
              <div className="cockpit-stat-pill-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              </div>
            </div>
            <div className="pill-metric-row">
              <span className="cockpit-stat-pill-value">{dashboardStats.sentMonth.toLocaleString()}</span>
              <span className="pill-tag">Delivered</span>
            </div>
          </div>

          <div className="cockpit-stat-pill">
            <div className="cockpit-stat-pill-top">
              <span className="cockpit-stat-pill-label">Scheduled Queue</span>
              <div className="cockpit-stat-pill-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 2 7 12 12 22 7 12 2" />
                  <polyline points="2 17 12 22 22 17" />
                  <polyline points="2 12 12 17 22 12" />
                </svg>
              </div>
            </div>
            <div className="pill-metric-row">
              <span className="cockpit-stat-pill-value">{totals.jobs.toLocaleString()}</span>
              <span className="pill-tag">Recipient jobs</span>
            </div>
          </div>

          <div className="cockpit-stat-pill">
            <div className="cockpit-stat-pill-top">
              <span className="cockpit-stat-pill-label">Subscription Tier</span>
              <div className="cockpit-stat-pill-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </div>
            </div>
            <div className="pill-metric-row">
              <span className="cockpit-stat-pill-value" style={{ fontSize: "1.2rem", textTransform: "capitalize" }}>
                {plan.name}
              </span>
              <span className="pill-tag">{planLimits.smtpInboxLimit} Inbox slot{planLimits.smtpInboxLimit > 1 ? "s" : ""}</span>
            </div>
          </div>
        </section>

        {/* Quick Capabilities Grid */}
        <section className="dashboard-quick-grid" aria-label="Capabilities and Automation Shortcuts">
          <Link href="/templates" className="dashboard-quick-card">
            <div className="dashboard-quick-info">
              <div className="dashboard-quick-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
              </div>
              <div>
                <h3 className="dashboard-quick-title">Outreach Playbooks</h3>
                <p className="dashboard-quick-desc">Tested high-conversion sequence templates and steps</p>
              </div>
            </div>
            <span className="ghost-button" style={{ fontSize: "0.82rem", padding: "5px 12px", pointerEvents: "none" }}>
              Templates →
            </span>
          </Link>

          <Link href="/feature-center" className="dashboard-quick-card">
            <div className="dashboard-quick-info">
              <div className="dashboard-quick-icon">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </div>
              <div>
                <h3 className="dashboard-quick-title">Feature Center</h3>
                <p className="dashboard-quick-desc">Warmup schedules, safety limits, automation &amp; API keys</p>
              </div>
            </div>
            <span className="ghost-button" style={{ fontSize: "0.82rem", padding: "5px 12px", pointerEvents: "none" }}>
              Workspace →
            </span>
          </Link>
        </section>

        {/* Campaign Operations Table & Live Log */}
        <section className="card" aria-label="Campaign Operations">
          <div className="link-row" style={{ justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h2 style={{ fontSize: "1.15rem", margin: 0, fontWeight: 700 }}>Campaign Operations</h2>
                <span className="pill" style={{ fontSize: "0.74rem" }}>
                  {typedCampaigns.length} sequence{typedCampaigns.length === 1 ? "" : "s"}
                </span>
              </div>
              <p className="muted" style={{ margin: "4px 0 0 0", fontSize: "0.85rem" }}>
                Recent sequences, scheduled pacing, and live recipient delivery logs.
              </p>
            </div>
            <Link href="/campaigns/new" className="primary-button" style={{ padding: "7px 15px", fontSize: "0.84rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              New Campaign
            </Link>
          </div>

          {typedCampaigns.length === 0 ? (
            <div className="dashboard-empty-card">
              <div className="dashboard-empty-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h9" />
                  <polyline points="22,6 12,13 2,6" />
                  <circle cx="18" cy="18" r="3" />
                  <line x1="20.2" y1="20.2" x2="22" y2="22" />
                </svg>
              </div>
              <h3 style={{ fontWeight: 650, fontSize: "1.05rem", color: "var(--text)", margin: "0 0 6px 0" }}>
                No outreach campaigns launched yet
              </h3>
              <p className="muted" style={{ maxWidth: "460px", margin: "0 auto 18px auto", fontSize: "0.88rem", lineHeight: 1.5 }}>
                Pick a pre-built sequence from the template library or compose your custom message with automated pre-flight deliverability checks.
              </p>
              <Link href="/campaigns/new" className="primary-button" style={{ padding: "8px 18px", fontSize: "0.88rem" }}>
                + Create Your First Campaign
              </Link>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: "32%" }}>Campaign Name</th>
                    <th>Status</th>
                    <th>Recipients</th>
                    <th>Progress</th>
                    <th>Scheduled</th>
                    <th style={{ textAlign: "right" }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {typedCampaigns.map((campaign) => (
                    <tr key={campaign.id}>
                      <td data-label="Campaign Name">
                        <Link href={`/campaigns/${campaign.id}`} style={{ fontWeight: 650, color: "var(--text)" }}>
                          {campaign.name}
                        </Link>
                        {campaign.stats.blockedReason ? (
                          <p className="muted" style={{ fontSize: "0.78rem", marginTop: 2, color: "var(--error)" }}>
                            {campaign.stats.blockedReason}
                          </p>
                        ) : null}
                      </td>
                      <td data-label="Status">
                        <span className={`status ${campaign.status}`}>{campaign.status}</span>
                      </td>
                      <td data-label="Recipients">
                        <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{campaign._count.recipients.toLocaleString()}</span>
                      </td>
                      <td data-label="Progress">
                        <div className="progress-cell" style={{ minWidth: 130 }}>
                          <label htmlFor={`progress-${campaign.id}`} className="sr-only">
                            Campaign progress
                          </label>
                          <progress id={`progress-${campaign.id}`} max={100} value={campaign.stats.percent || 0} />
                          <span className="muted" style={{ fontSize: "0.76rem", fontVariantNumeric: "tabular-nums" }}>
                            {campaign.stats.done || 0}/{campaign._count.emailJobs} ({campaign.stats.percent || 0}%)
                          </span>
                        </div>
                      </td>
                      <td data-label="Scheduled">{formatDate(campaign.scheduledAt)}</td>
                      <td data-label="Action" style={{ textAlign: "right" }}>
                        {campaign.status === "DRAFT" ? (
                          <LaunchButton campaignId={campaign.id} disabled={isLaunchBlocked} />
                        ) : (
                          <Link href={`/campaigns/${campaign.id}`} className="ghost-button" style={{ padding: "5px 12px", fontSize: "0.82rem" }}>
                            Details →
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    );
  } catch (error) {
    console.error("Dashboard error:", error);
    const { isDatabaseHealthy } = await import("@/lib/db");
    const dbHealthy = isDatabaseHealthy();

    let heading = "Dashboard Unavailable";
    let message = "Unable to load your dashboard right now. Please refresh after the database is healthy.";

    if (dbHealthy) {
      if (error instanceof Error && error.message.includes("active plan")) {
        heading = "Subscription Required";
        message = "An active plan is required to access your dashboard. Please check your billing or contact support.";
      } else {
        heading = "Dashboard Error";
        message = "An unexpected error occurred while loading your dashboard. Please try again later.";
      }
    }

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />
        <section className="error-boundary-fallback" role="alert" style={{ maxWidth: 580, margin: "40px auto", padding: "32px 24px", textAlign: "center" }}>
          <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--error-bg)", color: "var(--error)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px auto" }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 8px 0" }}>{heading}</h2>
          <p className="muted" style={{ margin: "0 0 16px 0", fontSize: "0.9rem", lineHeight: 1.5 }}>
            {message}
          </p>
          <p className="error-boundary-detail" style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 20 }}>
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 10 }}>
            <Link href="/dashboard" className="primary-button" style={{ padding: "8px 16px", fontSize: "0.85rem" }}>
              Refresh Dashboard
            </Link>
            <Link href="/contact" className="ghost-button" style={{ padding: "8px 16px", fontSize: "0.85rem" }}>
              Contact Support
            </Link>
          </div>
        </section>
      </main>
    );
  }
}
