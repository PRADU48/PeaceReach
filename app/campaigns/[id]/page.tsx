import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProtectedPageUser } from "@/lib/page-auth";
import { AppNav } from "@/components/app-nav";
import { LaunchButton } from "@/components/launch-button";
import { LiveRuntime } from "@/components/live-runtime";
import { getCampaignDetailById } from "@/lib/campaign-store";
import { createPageMetadata } from "@/lib/metadata";
import { listSmtpAccountsByUserId } from "@/lib/smtp-store";
import { decryptValue } from "@/lib/crypto";
import { getPlanById } from "@/lib/plan-limits";
import { isPrivilegedDevEmail } from "@/lib/dev-access";

type CampaignDetail = {
  id: string;
  name: string;
  subject: string;
  message: string;
  status: string;
  scheduledAt: Date | null;
  recipients: Array<{
    id: string;
    email: string;
    name: string | null;
    company: string | null;
    status: string;
  }>;
  emailJobs: Array<{
    id: string;
    recipientId: string;
    sendAt: Date;
    step: number;
    status: string;
  }>;
  followUps: Array<{
    id: string;
    step: number;
    delayDays: number;
    subject: string;
    message: string;
  }>;
  emailLogs: Array<{
    id: string;
    recipientId: string | null;
    createdAt: Date;
    toEmail: string;
    step: number;
    status: string;
    error: string | null;
  }>;
};

export default async function CampaignDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { user } = await requireProtectedPageUser({
    nextPath: "/history",
    requirePlan: true
  });
  const { id } = await params;

  const detail = await getCampaignDetailById(user.id, id);

  if (!detail) {
    notFound();
  }

  const campaignDetail = detail;
  const plan = getPlanById(user.currentPlanId) || getPlanById("starter");
  if (!plan) {
    notFound();
  }

  const isPrivilegedDev = process.env.NODE_ENV !== "production" && isPrivilegedDevEmail(user.email);

  try {
    const smtpAccounts = await listSmtpAccountsByUserId(user.id);
    const gmailAccounts = smtpAccounts.filter(a => a.host === "gmail" || a.host === "gmail-api");
    const hasInboxes = isPrivilegedDev || gmailAccounts.length > 0;
    
    let healthyGmailAccounts = [];
    if (hasInboxes) {
      healthyGmailAccounts = gmailAccounts.filter(account => {
        try {
          const decrypted = decryptValue(account.encryptedPassword);
          const payload = JSON.parse(decrypted);
          if (!payload.refreshToken) return false;
          if (payload.status === "reconnect_required" || payload.status === "disconnected") return false;
          return true;
        } catch {
          return false;
        }
      });
    }
    const isLaunchBlocked = isPrivilegedDev ? false : (!hasInboxes || healthyGmailAccounts.length === 0);
    const launchBlockReason = !hasInboxes 
      ? "Connect your Gmail account to start sending campaigns."
      : "Reconnect your Gmail account to start sending campaigns.";

    const campaign = campaignDetail.campaign as CampaignDetail;
    const pendingJobs = campaignDetail.progressCounts.pendingJobs;
    const sentLogs = campaignDetail.progressCounts.sentLogs;
    const failedLogs = campaignDetail.progressCounts.failedLogs;
    const blockedReason = campaignDetail.progressCounts.blockedReason;
    const totalJobs = sentLogs + failedLogs + pendingJobs;
    const progressPercent = totalJobs > 0 ? Math.round(((sentLogs + failedLogs) / totalJobs) * 100) : 0;
    const firstSendByRecipient = new Map<string, Date>();
    const lastLogByRecipient = new Map<string, Date>();

    for (const job of campaignDetail.emailJobs) {
      if (job.step !== 1) {
        continue;
      }

      const current = firstSendByRecipient.get(job.recipientId);
      if (!current || job.sendAt < current) {
        firstSendByRecipient.set(job.recipientId, job.sendAt);
      }
    }

    for (const log of campaignDetail.emailLogs) {
      if (!log.recipientId) {
        continue;
      }

      const current = lastLogByRecipient.get(log.recipientId);
      if (!current || log.createdAt > current) {
        lastLogByRecipient.set(log.recipientId, log.createdAt);
      }
    }

    const campaignStopAt =
      campaign.status === "COMPLETED" || campaign.status === "FAILED"
        ? campaignDetail.emailLogs.reduce<Date | null>(
            (latest, log) => (!latest || log.createdAt > latest ? log.createdAt : latest),
            null
          )
        : null;
    const runtimeStart =
      campaign.status === "DRAFT"
        ? null
        : campaign.scheduledAt || Array.from(firstSendByRecipient.values()).sort((left, right) => left.getTime() - right.getTime())[0] || null;
    const recipientsCsv = [
      "email,name,company,status",
      ...campaignDetail.recipients.map((recipient) =>
        [recipient.email, recipient.name || "", recipient.company || "", recipient.status]
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(",")
      )
    ].join("\n");

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        <div className="page-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <Link href="/history" className="ghost-button" style={{ fontSize: "0.78rem", padding: "3px 9px" }}>
                ← Campaigns
              </Link>
              <span className="muted" style={{ fontSize: "0.85rem" }}>/</span>
              <span className="pill pill-burgundy">Sequence Detail</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h1 className="page-title" style={{ margin: 0 }}>
                {campaign.name}
              </h1>
              <span className={`status ${campaign.status}`}>{campaign.status}</span>
            </div>
            <p className="page-subtitle" style={{ marginTop: 4 }}>
              Subject: &ldquo;<strong>{campaign.subject}</strong>&rdquo;
            </p>
          </div>

          <div className="page-header-actions">
            {plan.id !== "lite" ? (
              <a
                href={`data:text/csv;charset=utf-8,${encodeURIComponent(recipientsCsv)}`}
                download={`${campaign.name.replaceAll(/\s+/g, "-").toLowerCase()}-recipients.csv`}
                className="ghost-button"
                style={{ fontSize: "0.84rem", padding: "7px 14px" }}
              >
                Export CSV
              </a>
            ) : null}
            {campaign.status === "DRAFT" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                <LaunchButton campaignId={campaign.id} disabled={isLaunchBlocked} />
                {isLaunchBlocked && (
                  <span className="warning" style={{ fontSize: "0.8rem", padding: "3px 8px", margin: 0 }}>
                    {launchBlockReason}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Cockpit telemetry strip */}
        <section className="cockpit-secondary-strip">
          <div className="cockpit-stat-pill">
            <span className="pill-label">Audience Size</span>
            <div className="pill-metric-row">
              <span className="pill-val">{campaignDetail.recipients.length}</span>
              <span className="pill-tag">Recipients</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Delivered Sends</span>
            <div className="pill-metric-row">
              <span className="pill-val" style={{ color: "var(--success)" }}>{sentLogs}</span>
              <span className="pill-tag">Success</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Dispatch Errors</span>
            <div className="pill-metric-row">
              <span className="pill-val" style={{ color: failedLogs > 0 ? "var(--danger)" : "inherit" }}>
                {failedLogs}
              </span>
              <span className="pill-tag">{failedLogs > 0 ? "Bounced" : "Zero errors"}</span>
            </div>
          </div>
          <div className="cockpit-stat-pill">
            <span className="pill-label">Queue Pending</span>
            <div className="pill-metric-row">
              <span className="pill-val">{pendingJobs}</span>
              <span className="pill-tag">Scheduled</span>
            </div>
          </div>
        </section>

        {/* Execution Progress & Live Runtime */}
        <section className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
            <div>
              <h2 style={{ fontSize: "1.08rem", fontWeight: 700, margin: 0 }}>Sequence Dispatch Progress</h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                Humanized randomized pacing intervals ensure high primary inbox placement.
              </p>
            </div>
            <span style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--primary)" }}>
              {sentLogs + failedLogs} of {totalJobs || 0} jobs processed ({progressPercent}%)
            </span>
          </div>

          <div className="cockpit-meter-bar" style={{ height: 8, marginBottom: 12 }}>
            <div className="cockpit-meter-fill" style={{ width: `${progressPercent}%` }} />
          </div>

          {blockedReason ? (
            <div className="warning" style={{ marginBottom: 10, padding: "8px 12px" }}>
              ⚠️ {blockedReason}
            </div>
          ) : null}

          <div style={{ paddingTop: 10, borderTop: "1px solid var(--border-subtle)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.85rem" }}>
              <span className="dot-live" />
              <span className="muted">Live runtime:</span>
              <strong suppressHydrationWarning><LiveRuntime startedAt={runtimeStart} stopAt={campaignStopAt} /></strong>
            </div>
            {campaign.message ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.82rem", maxWidth: 540 }}>
                First-touch snippet: &ldquo;{campaign.message.length > 90 ? `${campaign.message.slice(0, 90)}…` : campaign.message}&rdquo;
              </p>
            ) : null}
          </div>
        </section>

        {/* Sequence Steps Timeline */}
        {detail.followUps.length > 0 ? (
          <section className="card" style={{ marginBottom: 20 }}>
            <div style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: "1.08rem", fontWeight: 700, margin: 0 }}>Automated Follow-up Cadence</h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                Scheduled multi-touch steps halted instantly upon reply detection.
              </p>
            </div>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
              <div style={{ padding: "12px 14px", background: "var(--surface-secondary)", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <span className="pill pill-burgundy" style={{ fontSize: "0.72rem" }}>Step 1 · Initial Touch</span>
                  <span className="muted" style={{ fontSize: "0.74rem" }}>Day 0</span>
                </div>
                <p style={{ margin: 0, fontWeight: 600, fontSize: "0.88rem" }}>{campaign.subject}</p>
              </div>
              {detail.followUps.map((followUp: CampaignDetail["followUps"][number]) => (
                <div key={followUp.id} style={{ padding: "12px 14px", background: "var(--surface-secondary)", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span className="pill" style={{ fontSize: "0.72rem" }}>Step {followUp.step} · Follow-up</span>
                    <span className="pill pill-burgundy" style={{ fontSize: "0.72rem" }}>
                      +{followUp.delayDays} day{followUp.delayDays === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontWeight: 600, fontSize: "0.88rem" }}>{followUp.subject}</p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Recipients Table */}
        <section className="card" style={{ marginBottom: 20 }}>
          <div style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: "1.08rem", fontWeight: 700, margin: 0 }}>Recipients List</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>Prospects enrolled in this sequence.</p>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Status</th>
                  <th>Runtime</th>
                </tr>
              </thead>
              <tbody>
                {campaignDetail.recipients.map((recipient: CampaignDetail["recipients"][number]) => (
                  <tr key={recipient.id}>
                    <td data-label="Email" style={{ fontWeight: 600 }}>{recipient.email}</td>
                    <td data-label="Name">{recipient.name || "—"}</td>
                    <td data-label="Company">{recipient.company || "—"}</td>
                    <td data-label="Status">
                      <span className={`status ${recipient.status === "SENT" ? "COMPLETED" : recipient.status === "FAILED" ? "FAILED" : "DRAFT"}`}>
                        {recipient.status}
                      </span>
                    </td>
                    <td data-label="Runtime" suppressHydrationWarning>
                      <LiveRuntime
                        startedAt={(recipient.status === "SENT" || recipient.status === "FAILED" ? firstSendByRecipient.get(recipient.id) : null) ?? null}
                        stopAt={(recipient.status === "SENT" || recipient.status === "FAILED" ? lastLogByRecipient.get(recipient.id) : null) ?? null}
                        targetAt={firstSendByRecipient.get(recipient.id) ?? null}
                        completed={recipient.status === "SENT" || recipient.status === "FAILED"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Email Logs */}
        <section className="card">
          <div style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: "1.08rem", fontWeight: 700, margin: 0 }}>Dispatch Logs</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>Real-time transmission records and provider response codes.</p>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>To</th>
                  <th>Step</th>
                  <th>Status</th>
                  <th>Error / Result</th>
                </tr>
              </thead>
              <tbody>
                {detail.emailLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: "24px 16px" }}>
                      <p className="muted" style={{ margin: 0 }}>No delivery logs generated yet.</p>
                    </td>
                  </tr>
                )}

                {detail.emailLogs.map((log: CampaignDetail["emailLogs"][number]) => (
                  <tr key={log.id}>
                    <td data-label="Time">{log.createdAt.toLocaleString()}</td>
                    <td data-label="To" style={{ fontWeight: 600 }}>{log.toEmail}</td>
                    <td data-label="Step">Step {log.step}</td>
                    <td data-label="Status">
                      <span className={`status ${log.status === "SENT" ? "COMPLETED" : "FAILED"}`}>
                        {log.status}
                      </span>
                    </td>
                    <td data-label="Error / Result">{log.error || "Delivered successfully"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      String((error as any).digest).startsWith("NEXT_HTTP_ERROR_FALLBACK")
    ) {
      throw error;
    }

    console.error("Campaign detail page error:", error);
    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />
        <section className="error-boundary-fallback" role="alert">
          <h2>Campaign Unavailable</h2>
          <p className="muted" style={{ marginTop: 8 }}>The campaign detail page could not be loaded right now. Please try again later.</p>
          <p className="error-boundary-detail">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
        </section>
      </main>
    );
  }
}

export const metadata: Metadata = createPageMetadata({
  title: "Campaign Detail",
  description: "Review campaign progress, recipients, follow-ups, and delivery logs.",
  path: "/campaigns",
  noIndex: true
});
