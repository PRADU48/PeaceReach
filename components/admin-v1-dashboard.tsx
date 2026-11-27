"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";
import {
  Chart as ChartJS,
  ArcElement,
  BarElement,
  CategoryScale,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  RadialLinearScale,
  Tooltip
} from "chart.js";
import { Bar, Doughnut, Line, Radar } from "react-chartjs-2";

ChartJS.register(CategoryScale, LinearScale, RadialLinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend);

type View = "overview" | "system" | "queue" | "billing" | "cron" | "compliance" | "audit";

type ApiSuccess<T> = { ok: true; data: T };
type ApiFailure = { ok: false; error: { code: string; message: string } };
type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
type HealthState = "Healthy" | "Warning" | "Critical";

type AdminOverview = {
  system: {
    registrationMode: "OPEN" | "WAITLIST" | "CLOSED";
    queueProcessingPaused: boolean;
    smtpSendsDisabled: boolean;
    load: { userCount: number; webhookBacklog: number; emailBacklog: number; dbLatencyMs: number | null; dbHealthy: boolean };
  };
  queue: {
    counts: { due: number; claimed: number; failed: number; recovered: number; stuck: number; processing: number; skipped: number; cancelled: number };
    health: HealthState;
    workerStatus: string;
    lastRecovery: { at: string; result: Record<string, unknown> | null; error: string | null } | null;
  };
  billing: {
    lastRunAt: string | null;
    mismatches: number;
    repairedCount: number;
    failures: Array<{ subscriptionId: string; reason: string }>;
    missingProviderSubscriptionCount: number;
    healthySubscriptions: number;
    manualPrepaidCount: number;
  };
  cron: Array<{ name: string; eventType: string; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; durationMs: number; status: HealthState }>;
  compliance: { highRiskUsers: number; lockedUsers: number; restrictedUsers: number; health: HealthState };
  recentAudit: Array<{ id: string; actor: string; action: string; targetType: string; targetId: string; timestamp: string; metadata: Record<string, unknown>; result: "success" | "failure" }>;
  chartMetrics: {
    queueCurrent: { due: number; claimed: number; failed: number; recovered: number; stuck: number; processing: number };
    billingCurrent: { healthy: number; mismatched: number; manualPrepaid: number; failed: number };
    cronCurrent: Array<{ name: string; durationMs: number; status: HealthState }>;
    loadCurrent: { userCount: number; webhookBacklog: number; emailBacklog: number; dbLatencyMs: number };
  };
};

type ComplianceSearchResult = {
  userId: string;
  email: string;
  compliance: { enforcementLevel: string; accountLocked: boolean; sendingRestricted: boolean; reasonSummary: string | null; updatedAt: string } | null;
};

type AuditList = {
  page: number;
  pageSize: number;
  items: Array<{ id: string; actor: string; action: string; targetType: string; targetId: string; metadata: Record<string, unknown>; timestamp: string }>;
};

async function callApi<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const payload = (await response.json()) as ApiResponse<T>;
  if (!payload.ok) throw new Error(payload.error.message);
  return payload.data;
}

function fmtDate(value: string | null | undefined) {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function healthClass(state: HealthState) {
  if (state === "Critical") return "status FAILED";
  if (state === "Warning") return "status DRAFT";
  return "status COMPLETED";
}

export function AdminV1Dashboard({ view }: { view: View }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const [systemForm, setSystemForm] = useState({ registrationMode: "OPEN", queueProcessingPaused: false, smtpSendsDisabled: false, reason: "", confirmation: "" });
  const [billingAttachForm, setBillingAttachForm] = useState({ localSubscriptionId: "", userId: "", providerSubscriptionId: "", confirmation: "" });
  const [billingManualForm, setBillingManualForm] = useState({ localSubscriptionId: "", userId: "", entitlement: "", manualEntitlementExpiresAt: "", reason: "", confirmation: "" });
  const [complianceQuery, setComplianceQuery] = useState("");
  const [complianceResults, setComplianceResults] = useState<ComplianceSearchResult[]>([]);
  const [auditFilter, setAuditFilter] = useState({ action: "", actor: "", target: "" });
  const [auditItems, setAuditItems] = useState<AuditList["items"]>([]);
  const [confirmDialog, setConfirmDialog] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const closeConfirmDialog = useCallback(() => setConfirmDialog(null), []);
  useDialogAccessibility(Boolean(confirmDialog), closeConfirmDialog, confirmDialogRef);
  const isSystemFormDirtyRef = useRef(false);
  const auditAbortRef = useRef<AbortController | null>(null);

  const refreshOverview = useCallback(async () => {
    try {
      setError(null);
      const data = await callApi<AdminOverview>("/api/admin/overview", { cache: "no-store" });
      setOverview(data);
      if (!isSystemFormDirtyRef.current) {
        setSystemForm((current) => ({
          ...current,
          registrationMode: data.system.registrationMode,
          queueProcessingPaused: data.system.queueProcessingPaused,
          smtpSendsDisabled: data.system.smtpSendsDisabled
        }));
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load admin overview");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async (signal?: AbortSignal) => {
    auditAbortRef.current?.abort();
    const controller = signal ? null : new AbortController();
    const activeSignal = signal ?? controller?.signal;
    if (controller) auditAbortRef.current = controller;

    const params = new URLSearchParams({ page: "1", pageSize: "20" });
    if (auditFilter.action) params.set("action", auditFilter.action);
    if (auditFilter.actor) params.set("actor", auditFilter.actor);
    if (auditFilter.target) params.set("target", auditFilter.target);
    try {
      const data = await callApi<AuditList>(`/api/admin/audit?${params.toString()}`, {
        cache: "no-store",
        ...(activeSignal ? { signal: activeSignal } : {})
      });
      if (!activeSignal?.aborted) {
        setAuditItems(data.items);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!activeSignal?.aborted) {
        setAuditItems([]);
      }
    }
  }, [auditFilter.action, auditFilter.actor, auditFilter.target]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshOverview();
    }, 45000);
    return () => window.clearInterval(timer);
  }, [refreshOverview]);

  useEffect(() => {
    if (view !== "audit") return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadAudit(controller.signal);
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadAudit, view]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const queueChart = useMemo(() => {
    const metrics = overview?.chartMetrics.queueCurrent;
    return { labels: ["Due", "Claimed", "Failed", "Recovered", "Stuck", "Processing"], datasets: [{ label: "Queue Count", data: metrics ? [metrics.due, metrics.claimed, metrics.failed, metrics.recovered, metrics.stuck, metrics.processing] : [0, 0, 0, 0, 0, 0], backgroundColor: ["#0ea5e9", "#2563eb", "#dc2626", "#059669", "#f59e0b", "#8b5cf6"] }] };
  }, [overview]);

  const billingChart = useMemo(() => {
    const metrics = overview?.chartMetrics.billingCurrent;
    return { labels: ["Healthy", "Mismatched", "Manual Prepaid", "Failed"], datasets: [{ data: metrics ? [metrics.healthy, metrics.mismatched, metrics.manualPrepaid, metrics.failed] : [0, 0, 0, 0], backgroundColor: ["#16a34a", "#f59e0b", "#2563eb", "#dc2626"] }] };
  }, [overview]);

  const cronChart = useMemo(() => {
    const metrics = overview?.chartMetrics.cronCurrent ?? [];
    return { labels: metrics.map((item) => item.name), datasets: [{ label: "Last Duration (ms)", data: metrics.map((item) => item.durationMs), backgroundColor: "#0ea5e9" }] };
  }, [overview]);

  const loadChart = useMemo(() => {
    const metrics = overview?.chartMetrics.loadCurrent;
    return { labels: ["Users", "Webhook backlog", "Email backlog", "DB latency"], datasets: [{ label: "Load Snapshot", data: metrics ? [metrics.userCount, metrics.webhookBacklog, metrics.emailBacklog, metrics.dbLatencyMs] : [0, 0, 0, 0], borderColor: "#2563eb", backgroundColor: "rgba(37,99,235,0.12)", tension: 0.3 }] };
  }, [overview]);

  const complianceChart = useMemo(() => {
    const highRiskUsers = overview?.compliance.highRiskUsers ?? 0;
    const lockedUsers = overview?.compliance.lockedUsers ?? 0;
    const restrictedUsers = overview?.compliance.restrictedUsers ?? 0;
    return { labels: ["High Risk", "Locked", "Restricted"], datasets: [{ label: "Compliance Risk", data: [highRiskUsers, lockedUsers, restrictedUsers], backgroundColor: "rgba(239,68,68,0.2)", borderColor: "#ef4444" }] };
  }, [overview]);

  async function runAction<T>(action: () => Promise<T>, successMessage: string) {
    setWorking(true);
    try {
      await action();
      setToast(successMessage);
      await Promise.all([refreshOverview(), loadAudit()]);
    } catch (actionError) {
      setToast(actionError instanceof Error ? actionError.message : "Action failed");
    } finally {
      setWorking(false);
    }
  }

  if (loading) return <section className="card" style={{ marginTop: 20 }}><p>Loading admin dashboard...</p></section>;
  if (error) return <section className="card" style={{ marginTop: 20 }}><p>{error}</p><button onClick={() => void refreshOverview()}>Retry</button></section>;
  if (!overview) return <section className="card" style={{ marginTop: 20 }}><p>No admin data available.</p></section>;

  return (
    <div style={{ marginTop: 20, display: "grid", gap: 20, width: "100%" }}>
      {toast ? <aside className="warning-toast">{toast}</aside> : null}

      {(view === "overview" || view === "queue" || view === "billing" || view === "cron" || view === "compliance") ? (
        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2>Overview</h2>
            <button disabled={working} onClick={() => void refreshOverview()}>Refresh</button>
          </div>
          <p style={{ marginTop: 8 }}>Last updated: {new Date().toLocaleString()}</p>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", marginTop: 12 }}>
            <div><strong>Registration:</strong> {overview.system.registrationMode}</div>
            <div><strong>Queue status:</strong> {overview.system.queueProcessingPaused ? "Paused" : "Running"}</div>
            <div><strong>SMTP sends:</strong> {overview.system.smtpSendsDisabled ? "Disabled" : "Enabled"}</div>
            <div><strong>Queue health:</strong> <span className={healthClass(overview.queue.health)}>{overview.queue.health}</span></div>
            <div><strong>Compliance:</strong> <span className={healthClass(overview.compliance.health)}>{overview.compliance.health}</span></div>
            <div><strong>DB healthy:</strong> {overview.system.load.dbHealthy ? "Yes" : "No"}</div>
          </div>
        </section>
      ) : null}

      {view === "system" ? (
        <section className="card">
          <h2>System Controls</h2>
          <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
            <label>Registration mode<select value={systemForm.registrationMode} onChange={(event) => { isSystemFormDirtyRef.current = true; setSystemForm((c) => ({ ...c, registrationMode: event.target.value })); }}><option value="OPEN">OPEN</option><option value="WAITLIST">WAITLIST</option><option value="CLOSED">CLOSED</option></select></label>
            <label><input type="checkbox" checked={systemForm.queueProcessingPaused} onChange={(event) => { isSystemFormDirtyRef.current = true; setSystemForm((c) => ({ ...c, queueProcessingPaused: event.target.checked })); }} /> Queue processing paused</label>
            <label><input type="checkbox" checked={systemForm.smtpSendsDisabled} onChange={(event) => { isSystemFormDirtyRef.current = true; setSystemForm((c) => ({ ...c, smtpSendsDisabled: event.target.checked })); }} /> SMTP sends disabled</label>
            <label>Reason<input style={{ width: "100%" }} value={systemForm.reason} onChange={(event) => { isSystemFormDirtyRef.current = true; setSystemForm((c) => ({ ...c, reason: event.target.value })); }} placeholder="Optional reason" /></label>
            <label>Confirmation<input style={{ width: "100%" }} value={systemForm.confirmation} onChange={(event) => { isSystemFormDirtyRef.current = true; setSystemForm((c) => ({ ...c, confirmation: event.target.value })); }} placeholder="Type CONFIRM" /></label>
            <button disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/system", { method: "POST", body: JSON.stringify(systemForm) }); isSystemFormDirtyRef.current = false; }, "System settings updated")}>Apply system updates</button>
          </div>
        </section>
      ) : null}

      {view === "queue" ? (
        <section className="card">
          <h2>Queue and Worker Operations</h2>
          <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Due</th><th>Claimed</th><th>Failed</th><th>Recovered</th><th>Stuck</th><th>Processing</th></tr></thead><tbody><tr><td data-label="Due">{overview.queue.counts.due}</td><td data-label="Claimed">{overview.queue.counts.claimed}</td><td data-label="Failed">{overview.queue.counts.failed}</td><td data-label="Recovered">{overview.queue.counts.recovered}</td><td data-label="Stuck">{overview.queue.counts.stuck}</td><td data-label="Processing">{overview.queue.counts.processing}</td></tr></tbody></table></div>
          <p style={{ marginTop: 8 }}>Last recovery: {fmtDate(overview.queue.lastRecovery?.at)}</p>
          <button disabled={working} onClick={() => setConfirmDialog({ title: "Confirm Queue Recovery", message: "Run safe queue recovery now?", onConfirm: () => { void runAction(async () => { await callApi("/api/admin/queue/recover", { method: "POST", body: JSON.stringify({ confirmation: "CONFIRM" }) }); }, "Queue recovery triggered"); } })}>Run safe queue recovery</button>
        </section>
      ) : null}

      {view === "billing" ? (
        <section className="card">
          <h2>Billing Integrity</h2>
          <p>Last reconciliation: {fmtDate(overview.billing.lastRunAt)}</p>
          <div style={{ marginTop: 8, display: "grid", gap: 6 }}><div>Mismatches: {overview.billing.mismatches}</div><div>Repaired: {overview.billing.repairedCount}</div><div>Failures: {overview.billing.failures.length}</div><div>Missing provider subscriptions: {overview.billing.missingProviderSubscriptionCount}</div></div>
          <button style={{ marginTop: 10 }} disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/billing/reconcile", { method: "POST", body: JSON.stringify({ limit: 100 }) }); }, "Billing reconciliation triggered")}>Run reconciliation</button>
          <h3 style={{ marginTop: 16 }}>Attach Provider Subscription</h3>
          <div style={{ display: "grid", gap: 8 }}>
            <input aria-label="Attach localSubscriptionId" style={{ width: "100%" }} placeholder="localSubscriptionId (optional)" value={billingAttachForm.localSubscriptionId} onChange={(event) => setBillingAttachForm((c) => ({ ...c, localSubscriptionId: event.target.value }))} />
            <input aria-label="Attach userId or accountId" style={{ width: "100%" }} placeholder="userId/accountId (optional)" value={billingAttachForm.userId} onChange={(event) => setBillingAttachForm((c) => ({ ...c, userId: event.target.value }))} />
            <input aria-label="Provider subscription ID" style={{ width: "100%" }} placeholder="providerSubscriptionId" value={billingAttachForm.providerSubscriptionId} onChange={(event) => setBillingAttachForm((c) => ({ ...c, providerSubscriptionId: event.target.value }))} />
            <input aria-label="Attach subscription confirmation" style={{ width: "100%" }} placeholder="Type CONFIRM" value={billingAttachForm.confirmation} onChange={(event) => setBillingAttachForm((c) => ({ ...c, confirmation: event.target.value }))} />
            <button disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/billing/attach-provider-subscription", { method: "POST", body: JSON.stringify({ localSubscriptionId: billingAttachForm.localSubscriptionId || undefined, userId: billingAttachForm.userId || undefined, provider: "razorpay", providerSubscriptionId: billingAttachForm.providerSubscriptionId, confirmation: billingAttachForm.confirmation }) }); }, "Provider subscription attached")}>Attach provider subscription</button>
          </div>
          <h3 style={{ marginTop: 16 }}>Mark Manual Prepaid</h3>
          <div style={{ display: "grid", gap: 8 }}>
            <input aria-label="Manual prepaid localSubscriptionId" style={{ width: "100%" }} placeholder="localSubscriptionId (optional)" value={billingManualForm.localSubscriptionId} onChange={(event) => setBillingManualForm((c) => ({ ...c, localSubscriptionId: event.target.value }))} />
            <input aria-label="Manual prepaid userId or accountId" style={{ width: "100%" }} placeholder="userId/accountId (optional)" value={billingManualForm.userId} onChange={(event) => setBillingManualForm((c) => ({ ...c, userId: event.target.value }))} />
            <input aria-label="Manual prepaid entitlement or plan" style={{ width: "100%" }} placeholder="entitlement/plan" value={billingManualForm.entitlement} onChange={(event) => setBillingManualForm((c) => ({ ...c, entitlement: event.target.value }))} />
            <input aria-label="Manual entitlement expiration date and time" style={{ width: "100%" }} type="datetime-local" value={billingManualForm.manualEntitlementExpiresAt} onChange={(event) => setBillingManualForm((c) => ({ ...c, manualEntitlementExpiresAt: event.target.value }))} />
            <input aria-label="Manual prepaid reason" style={{ width: "100%" }} placeholder="Reason" value={billingManualForm.reason} onChange={(event) => setBillingManualForm((c) => ({ ...c, reason: event.target.value }))} />
            <input aria-label="Manual prepaid confirmation" style={{ width: "100%" }} placeholder="Type CONFIRM" value={billingManualForm.confirmation} onChange={(event) => setBillingManualForm((c) => ({ ...c, confirmation: event.target.value }))} />
            <button disabled={working} onClick={() => setConfirmDialog({ title: "Confirm Manual Prepaid", message: "Confirm manual prepaid entitlement update?", onConfirm: () => { const isoDate = billingManualForm.manualEntitlementExpiresAt ? new Date(billingManualForm.manualEntitlementExpiresAt).toISOString() : ""; void runAction(async () => { await callApi("/api/admin/billing/manual-prepaid", { method: "POST", body: JSON.stringify({ localSubscriptionId: billingManualForm.localSubscriptionId || undefined, userId: billingManualForm.userId || undefined, entitlement: billingManualForm.entitlement || undefined, manualEntitlementExpiresAt: isoDate, reason: billingManualForm.reason, confirmation: billingManualForm.confirmation }) }); }, "Manual prepaid marked"); } })}>Mark manual prepaid</button>
          </div>
        </section>
      ) : null}

      {view === "cron" ? (
        <section className="card">
          <h2>Cron Health</h2>
          <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Cron</th><th>Status</th><th>Last success</th><th>Last failure</th><th>Last error</th><th>Duration</th></tr></thead><tbody>{overview.cron.map((item) => <tr key={item.eventType}><td data-label="Cron">{item.name}</td><td data-label="Status"><span className={healthClass(item.status)}>{item.status}</span></td><td data-label="Last success">{fmtDate(item.lastSuccessAt)}</td><td data-label="Last failure">{fmtDate(item.lastFailureAt)}</td><td data-label="Last error">{item.lastError ?? "-"}</td><td data-label="Duration">{item.durationMs} ms</td></tr>)}</tbody></table></div>
        </section>
      ) : null}

      {view === "compliance" ? (
        <section className="card">
          <h2>User Risk and Compliance</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <input style={{ width: "100%" }} value={complianceQuery} onChange={(event) => setComplianceQuery(event.target.value)} placeholder="Search by email or user ID" aria-label="Search user" />
            <button disabled={working} onClick={() => void runAction(async () => { const data = await callApi<ComplianceSearchResult[]>(`/api/admin/compliance/search?query=${encodeURIComponent(complianceQuery)}`); setComplianceResults(data); }, "Compliance search completed")}>Search</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>User</th><th>Email</th><th>Risk</th><th>Locked</th><th>Restricted</th><th>Reason</th><th>Actions</th></tr></thead><tbody>{complianceResults.length === 0 ? <tr><td colSpan={7}>No results</td></tr> : complianceResults.map((item) => <tr key={item.userId}><td data-label="User">{item.userId}</td><td data-label="Email">{item.email}</td><td data-label="Risk">{item.compliance?.enforcementLevel ?? "-"}</td><td data-label="Locked">{item.compliance?.accountLocked ? "Yes" : "No"}</td><td data-label="Restricted">{item.compliance?.sendingRestricted ? "Yes" : "No"}</td><td data-label="Reason">{item.compliance?.reasonSummary ?? "-"}</td><td data-label="Actions"><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><button disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/compliance/action", { method: "POST", body: JSON.stringify({ userId: item.userId, action: "unlock", confirmation: "CONFIRM" }) }); if (complianceQuery.trim()) { const refreshed = await callApi<ComplianceSearchResult[]>(`/api/admin/compliance/search?query=${encodeURIComponent(complianceQuery)}`); setComplianceResults(refreshed); } }, "User unlocked")}>Unlock</button><button disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/compliance/action", { method: "POST", body: JSON.stringify({ userId: item.userId, action: "review", confirmation: "CONFIRM" }) }); if (complianceQuery.trim()) { const refreshed = await callApi<ComplianceSearchResult[]>(`/api/admin/compliance/search?query=${encodeURIComponent(complianceQuery)}`); setComplianceResults(refreshed); } }, "Restriction reviewed")}>Mark reviewed</button><button disabled={working} onClick={() => void runAction(async () => { await callApi("/api/admin/compliance/action", { method: "POST", body: JSON.stringify({ userId: item.userId, action: "clear_restriction", confirmation: "CONFIRM" }) }); if (complianceQuery.trim()) { const refreshed = await callApi<ComplianceSearchResult[]>(`/api/admin/compliance/search?query=${encodeURIComponent(complianceQuery)}`); setComplianceResults(refreshed); } }, "Restriction cleared")}>Clear restriction</button></div></td></tr>)}</tbody></table></div>
        </section>
      ) : null}

      {view === "audit" ? (
        <section className="card">
          <h2>Admin Audit Timeline</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <input aria-label="Filter by audit action" style={{ width: "100%" }} placeholder="Action" value={auditFilter.action} onChange={(event) => setAuditFilter((c) => ({ ...c, action: event.target.value }))} />
            <input aria-label="Filter by audit actor" style={{ width: "100%" }} placeholder="Actor" value={auditFilter.actor} onChange={(event) => setAuditFilter((c) => ({ ...c, actor: event.target.value }))} />
            <input aria-label="Filter by audit target" style={{ width: "100%" }} placeholder="Target" value={auditFilter.target} onChange={(event) => setAuditFilter((c) => ({ ...c, target: event.target.value }))} />
            <button disabled={working} onClick={() => void loadAudit()}>Apply filters</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Metadata</th></tr></thead><tbody>{auditItems.length === 0 ? <tr><td colSpan={5}>No audit events</td></tr> : auditItems.map((item) => <tr key={item.id}><td data-label="Time">{fmtDate(item.timestamp)}</td><td data-label="Actor">{item.actor}</td><td data-label="Action">{item.action}</td><td data-label="Target">{item.targetType}:{item.targetId ?? "-"}</td><td data-label="Metadata">{JSON.stringify(item.metadata).slice(0, 180)}</td></tr>)}</tbody></table></div>
        </section>
      ) : null}

      {confirmDialog ? (
        <div className="modal-backdrop" role="presentation" onClick={closeConfirmDialog}>
          <div
            ref={confirmDialogRef}
            tabIndex={-1}
            className="card modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            style={{ maxWidth: 420 }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="admin-confirm-title" style={{ marginBottom: 8 }}>{confirmDialog.title}</h2>
            <p className="muted" style={{ marginBottom: 16 }}>{confirmDialog.message}</p>
            <div className="link-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="ghost-button" onClick={closeConfirmDialog}>Cancel</button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action();
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {(view === "overview" || view === "queue" || view === "billing" || view === "cron" || view === "compliance") ? (
        <section className="card">
          <h2>Visual Analytics</h2>
          <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", marginTop: 10 }}>
            <div style={{ minHeight: 320, maxHeight: 320, overflow: "hidden" }}>
              <h3>Queue Health</h3>
              <div style={{ position: "relative", height: 260, width: "100%", maxWidth: "100%" }}>
                <Bar data={queueChart} options={{ responsive: true, maintainAspectRatio: false }} />
              </div>
            </div>
            <div style={{ minHeight: 320, maxHeight: 320, overflow: "hidden" }}>
              <h3>Billing Integrity</h3>
              <div style={{ position: "relative", height: 260, width: "100%", maxWidth: "100%" }}>
                <Doughnut data={billingChart} options={{ responsive: true, maintainAspectRatio: false }} />
              </div>
            </div>
            <div style={{ minHeight: 320, maxHeight: 320, overflow: "hidden" }}>
              <h3>Cron Status</h3>
              <div style={{ position: "relative", height: 260, width: "100%", maxWidth: "100%" }}>
                <Bar data={cronChart} options={{ responsive: true, maintainAspectRatio: false }} />
              </div>
            </div>
            <div style={{ minHeight: 320, maxHeight: 320, overflow: "hidden" }}>
              <h3>System Load</h3>
              <div style={{ position: "relative", height: 260, width: "100%", maxWidth: "100%" }}>
                <Line data={loadChart} options={{ responsive: true, maintainAspectRatio: false }} />
              </div>
            </div>
            <div style={{ minHeight: 320, maxHeight: 320, overflow: "hidden" }}>
              <h3>Compliance Risk</h3>
              <div style={{ position: "relative", height: 260, width: "100%", maxWidth: "100%" }}>
                <Radar data={complianceChart} options={{ responsive: true, maintainAspectRatio: false }} />
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
