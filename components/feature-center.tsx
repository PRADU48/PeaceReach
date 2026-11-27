"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Plan } from "@/lib/plans";
import { FormError, FormSuccess } from "@/components/form-error";

type FeatureCenterProps = {
  plan: Plan;
  data: {
    workspace: {
      teamWorkspace: {
        teamName: string;
        seats: number;
        members: Array<{ email: string; role: string }>;
        updatedAt: string;
      } | null;
      trackingDomain: {
        domain: string;
        status: "pending" | "verified";
        notes: string;
        updatedAt: string;
      } | null;
      experiments: Array<{
        id: string;
        name: string;
        hypothesis: string;
        subjectA: string;
        subjectB: string;
        bodyA: string;
        bodyB: string;
        status: "draft" | "running";
        createdAt: string;
      }>;
      automationRules: Array<{
        id: string;
        name: string;
        trigger: string;
        action: string;
        status: "active" | "paused";
        createdAt: string;
      }>;
      apiTokens: Array<{
        id: string;
        name: string;
        token: string;
        createdAt: string;
      }>;
      webhookEndpoints: Array<{
        id: string;
        label: string;
        url: string;
        eventType: string;
        status: "active" | "paused";
        createdAt: string;
      }>;
      reports: Array<{
        id: string;
        clientName: string;
        brandName: string;
        summary: string;
        status: "draft" | "ready";
        createdAt: string;
      }>;
    };
    metrics: {
      smtpConfigured: boolean;
      sentToday: number;
      sentMonth: number;
      runningCount: number;
      dailyUsagePct: number;
      totalSent: number;
      totalFailed: number;
      bounceRate: number;
    };
    recommendations: string[];
    warmupSchedule: string[];
    warmupLanes: Array<{
      fromEmail: string;
      ageInDays: number;
      dailyCap: number;
      usedToday: number;
      remainingToday: number;
      warmupStage: string;
    }>;
    rotationPolicy: string;
    modules: Array<{
      key: string;
      title: string;
      description: string;
      enabled: boolean;
    }>;
  };
};

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

function ModuleLock({ title, planName }: { title: string; planName: string }) {
  const router = useRouter();
  return (
    <section
      className="card"
      style={{
        padding: "var(--space-6)",
        background: "linear-gradient(180deg, #FFFFFF 0%, #FAF9F5 100%)",
        border: "1px dashed var(--border-strong)",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "var(--space-4)"
      }}
    >
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: "var(--space-3)" }}>
          <span className="pill pill-burgundy" style={{ fontSize: "0.72rem" }}>
            Starter Module
          </span>
          <span className="status status-paused" style={{ fontSize: "0.72rem" }}>
            Locked on {planName}
          </span>
        </div>
        <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: "0 0 6px 0" }}>{title}</h2>
        <p className="muted" style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.55 }}>
          This capability is reserved for <strong>Starter</strong> workspaces. Upgrade your license to unlock automated orchestration, custom rules, and multi-user seats.
        </p>
      </div>

      <div>
        <button
          type="button"
          className="ghost-button"
          style={{ fontSize: "0.82rem", borderColor: "var(--primary)", color: "var(--primary)", width: "100%", justifyContent: "center" }}
          onClick={() => router.push("/payments")}
        >
          Unlock Module with Starter ($19/mo) →
        </button>
      </div>
    </section>
  );
}

export function FeatureCenter({ plan, data }: FeatureCenterProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function submit(payload: Record<string, unknown>) {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFeedback("");

    try {
      const response = await fetch("/api/feature-center", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const result = await response.json();
      if (!response.ok) {
        setFeedback(result.error || "Request failed");
        return;
      }

      if (result.apiToken?.token) {
        setFeedback(`Created API token: ${result.apiToken.token}`);
      } else {
        setFeedback("Configuration saved successfully.");
      }

      startTransition(() => {
        router.refresh();
      });
    } catch {
      setFeedback("Network error — please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "var(--space-6)" }}>
      {/* Cockpit Stats Strip */}
      <section className="cockpit-secondary-strip">
        <div className="cockpit-stat-pill">
          <span className="pill-label">Workspace Plan</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ fontSize: "1.1rem" }}>{plan.name}</span>
            <span className="pill-tag">{plan.id === "lite" ? "$9/mo" : "$19/mo"}</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Daily Send Throttle</span>
          <div className="pill-metric-row">
            <span className="pill-val">{data.metrics.dailyUsagePct}%</span>
            <span className="pill-tag">{data.metrics.sentToday} sent today</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Bounce Rate</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ color: data.metrics.bounceRate > 5 ? "var(--danger)" : "var(--success)" }}>
              {data.metrics.bounceRate}%
            </span>
            <span className="pill-tag">&lt;3% safe target</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Google API Status</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ color: data.metrics.smtpConfigured ? "var(--success)" : "var(--warning)" }}>
              {data.metrics.smtpConfigured ? "Connected" : "Setup Needed"}
            </span>
            <span className="pill-tag">OAuth 2.0</span>
          </div>
        </div>
      </section>

      {/* Global Feedback Banner */}
      {feedback ? (
        <div>
          {feedback.startsWith("Network error") || feedback.includes("failed") ? (
            <FormError error={feedback} />
          ) : (
            <FormSuccess message={feedback} />
          )}
        </div>
      ) : null}

      {/* Platform Capability Matrix */}
      <section className="card" style={{ padding: "var(--space-6)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)", flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Platform Capability Matrix</h2>
            <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
              Overview of active engines and locked premium modules under your current workspace license.
            </p>
          </div>
          <span className="pill" style={{ fontSize: "0.75rem" }}>
            {plan.name} Tier
          </span>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: "25%" }}>Module</th>
                <th style={{ width: "18%" }}>Status</th>
                <th>Functional Scope</th>
              </tr>
            </thead>
            <tbody>
              {data.modules.map((module) => (
                <tr key={module.key}>
                  <td data-label="Module" style={{ fontWeight: 600, color: "var(--text)" }}>
                    {module.title}
                  </td>
                  <td data-label="Status">
                    {module.enabled ? (
                      <span className="status status-verified">Active</span>
                    ) : (
                      <span className="status status-paused">Upgrade required</span>
                    )}
                  </td>
                  <td data-label="Functional Scope" style={{ fontSize: "0.86rem", color: "var(--text-secondary)" }}>
                    {module.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Warmup & Audit Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", gap: "var(--space-6)" }}>
        {plan.capabilities.warmup ? (
          <section className="card" style={{ padding: "var(--space-6)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Warmup Planner</h2>
              <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
            </div>
            <p className="muted" style={{ fontSize: "0.85rem", marginBottom: "var(--space-3)" }}>
              Algorithmic ramp schedule to protect sender reputation:
            </p>
            <div style={{ display: "grid", gap: 6, marginBottom: "var(--space-4)" }}>
              {data.warmupSchedule.map((item, idx) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "6px 10px",
                    background: "var(--surface-secondary)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "0.82rem",
                    color: "var(--text)"
                  }}
                >
                  <span style={{ fontWeight: 700, color: "var(--primary)", minWidth: 20 }}>#{idx + 1}</span>
                  <span>{item}</span>
                </div>
              ))}
            </div>

            {data.warmupLanes.length > 0 && (
              <div>
                <h3 style={{ fontSize: "0.88rem", fontWeight: 700, marginBottom: 8 }}>Active Mailbox Warmup Lanes</h3>
                <div style={{ display: "grid", gap: 6 }}>
                  {data.warmupLanes.map((lane) => (
                    <div
                      key={lane.fromEmail}
                      style={{
                        padding: "8px 12px",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: "var(--radius-sm)",
                        fontSize: "0.82rem"
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                        <span style={{ fontWeight: 650, color: "var(--text)" }}>{lane.fromEmail}</span>
                        <span className="pill" style={{ fontSize: "0.68rem" }}>
                          Stage: {lane.warmupStage.replaceAll("_", " ")}
                        </span>
                      </div>
                      <div style={{ color: "var(--text-muted)" }}>
                        {lane.usedToday} of {lane.dailyCap} sent today &bull; {lane.remainingToday} remaining capacity
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : (
          <ModuleLock title="Warmup Planner" planName={plan.name} />
        )}

        {plan.capabilities.deliverabilityAudit ? (
          <section className="card" style={{ padding: "var(--space-6)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Deliverability Audit</h2>
              <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
            </div>
            <p className="muted" style={{ fontSize: "0.85rem", marginBottom: "var(--space-3)" }}>
              Operational guidance for high inbox placement:
            </p>
            <div style={{ display: "grid", gap: 6, marginBottom: "var(--space-4)" }}>
              {data.recommendations.map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    padding: "6px 10px",
                    background: "var(--surface-secondary)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "0.82rem",
                    color: "var(--text)",
                    lineHeight: 1.4
                  }}
                >
                  <span style={{ color: "var(--success)", fontWeight: 700 }}>✓</span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <div style={{ padding: "8px 12px", background: "var(--surface-secondary)", borderRadius: "var(--radius-sm)", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
              <strong>Rotation Policy:</strong> {data.rotationPolicy}
            </div>
          </section>
        ) : (
          <ModuleLock title="Deliverability Audit" planName={plan.name} />
        )}
      </div>

      {/* Team Workspace */}
      {plan.capabilities.teamWorkspace ? (
        <section className="card" style={{ padding: "var(--space-6)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Team Workspace</h2>
              <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                Configure shared operator seats and role-based permissions.
              </p>
            </div>
            <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const membersRaw = String(form.get("members") || "");
              const members = membersRaw
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                  const [email, role] = line.split(",");
                  return { email: email?.trim() || "", role: (role || "operator").trim() };
                });
              void submit({
                action: "upsertWorkspace",
                teamName: String(form.get("teamName") || ""),
                seats: Number(form.get("seats") || 1),
                members
              });
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="teamName" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Team Name
                </label>
                <input
                  id="teamName"
                  name="teamName"
                  placeholder="e.g. Acme Growth Operations"
                  defaultValue={data.workspace.teamWorkspace?.teamName || ""}
                  required
                />
              </div>
              <div>
                <label htmlFor="seats" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Seat Allocation
                </label>
                <input
                  id="seats"
                  name="seats"
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={data.workspace.teamWorkspace?.seats || 3}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="members" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                Team Members (one per line: email, role)
              </label>
              <textarea
                id="members"
                name="members"
                rows={3}
                placeholder="alice@company.com, owner&#10;bob@company.com, analyst"
                defaultValue={data.workspace.teamWorkspace?.members.map((member) => `${member.email}, ${member.role}`).join("\n") || ""}
              />
              <p className="field-hint" style={{ marginTop: 4, fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Format: <code>email@domain.com, role</code> (e.g. owner, operator, analyst)
              </p>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
              <button className="primary-button" type="submit" disabled={isSubmitting || isPending}>
                {isPending ? "Saving Workspace..." : "Save Workspace Settings"}
              </button>
              {data.workspace.teamWorkspace && (
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  Last updated: {formatDate(data.workspace.teamWorkspace.updatedAt)}
                </span>
              )}
            </div>
          </form>
        </section>
      ) : (
        <ModuleLock title="Team Workspace" planName={plan.name} />
      )}

      {/* A/B Experiments */}
      {plan.capabilities.abTesting ? (
        <section className="card" style={{ padding: "var(--space-6)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>A/B Sequence Experiments</h2>
              <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                Test alternative subject lines and body variants with automatic statistical split testing.
              </p>
            </div>
            <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void submit({
                action: "createExperiment",
                name: String(form.get("name") || ""),
                hypothesis: String(form.get("hypothesis") || ""),
                subjectA: String(form.get("subjectA") || ""),
                subjectB: String(form.get("subjectB") || ""),
                bodyA: String(form.get("bodyA") || ""),
                bodyB: String(form.get("bodyB") || ""),
                status: String(form.get("status") || "draft")
              });
              event.currentTarget.reset();
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="expName" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Experiment Title
                </label>
                <input id="expName" name="name" placeholder="e.g. Pain Point vs Direct Question" required />
              </div>
              <div>
                <label htmlFor="expStatus" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Status
                </label>
                <select id="expStatus" name="status" defaultValue="draft">
                  <option value="draft">Draft (Inactive)</option>
                  <option value="running">Running (Live Split)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="expHypo" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                Hypothesis
              </label>
              <input id="expHypo" name="hypothesis" placeholder="e.g. Direct questions will generate 25% higher reply rates" required />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="subjA" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Variant A Subject
                </label>
                <input id="subjA" name="subjectA" placeholder="Subject line A..." required />
              </div>
              <div>
                <label htmlFor="subjB" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Variant B Subject
                </label>
                <input id="subjB" name="subjectB" placeholder="Subject line B..." required />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="bodyA" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Variant A Body
                </label>
                <textarea id="bodyA" name="bodyA" rows={4} placeholder="Hi {{name}}, variant A copy..." required />
              </div>
              <div>
                <label htmlFor="bodyB" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Variant B Body
                </label>
                <textarea id="bodyB" name="bodyB" rows={4} placeholder="Hi {{name}}, variant B copy..." required />
              </div>
            </div>

            <button className="primary-button" type="submit" disabled={isSubmitting || isPending} style={{ alignSelf: "start" }}>
              {isPending ? "Creating Experiment..." : "Save Experiment"}
            </button>
          </form>

          {data.workspace.experiments.length > 0 ? (
            <div style={{ marginTop: "var(--space-6)", display: "grid", gap: "var(--space-3)" }}>
              <h3 style={{ fontSize: "0.88rem", fontWeight: 700, margin: 0 }}>Existing Experiments</h3>
              {data.workspace.experiments.map((experiment) => (
                <div
                  key={experiment.id}
                  style={{
                    padding: "var(--space-3) var(--space-4)",
                    background: "var(--surface)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-sm)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 650, fontSize: "0.9rem", color: "var(--text)" }}>{experiment.name}</div>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 2 }}>{experiment.hypothesis}</div>
                  </div>
                  <span className={`status ${experiment.status === "running" ? "status-verified" : "status-paused"}`}>
                    {experiment.status}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <ModuleLock title="A/B Experiments" planName={plan.name} />
      )}

      {/* Automation Rules */}
      {plan.capabilities.advancedAutomation ? (
        <section className="card" style={{ padding: "var(--space-6)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Automation Workflows</h2>
              <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                Set rule-based reactive triggers to protect inboxes and auto-route hot leads.
              </p>
            </div>
            <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void submit({
                action: "createAutomationRule",
                name: String(form.get("name") || ""),
                trigger: String(form.get("trigger") || ""),
                actionValue: String(form.get("actionValue") || ""),
                status: String(form.get("status") || "active")
              });
              event.currentTarget.reset();
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="ruleName" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Rule Name
                </label>
                <input id="ruleName" name="name" placeholder="e.g. Bounce Safety Pause" required />
              </div>
              <div>
                <label htmlFor="ruleTrigger" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Trigger Condition
                </label>
                <input id="ruleTrigger" name="trigger" placeholder="e.g. bounce_rate &gt; 4.0%" required />
              </div>
              <div>
                <label htmlFor="ruleAction" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Execute Action
                </label>
                <input id="ruleAction" name="actionValue" placeholder="e.g. pause_campaign_and_alert" required />
              </div>
              <div>
                <label htmlFor="ruleStatus" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Status
                </label>
                <select id="ruleStatus" name="status" defaultValue="active">
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
            </div>

            <button className="primary-button" type="submit" disabled={isSubmitting || isPending} style={{ alignSelf: "start" }}>
              {isPending ? "Saving Rule..." : "Add Automation Rule"}
            </button>
          </form>

          {data.workspace.automationRules.length > 0 ? (
            <div style={{ marginTop: "var(--space-6)", display: "grid", gap: "var(--space-3)" }}>
              <h3 style={{ fontSize: "0.88rem", fontWeight: 700, margin: 0 }}>Active Automation Rules</h3>
              {data.workspace.automationRules.map((rule) => (
                <div
                  key={rule.id}
                  style={{
                    padding: "var(--space-3) var(--space-4)",
                    background: "var(--surface)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-sm)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 650, fontSize: "0.9rem", color: "var(--text)" }}>{rule.name}:</span>{" "}
                    <span style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                      IF <code>{rule.trigger}</code> THEN <code>{rule.action}</code>
                    </span>
                  </div>
                  <span className={`status ${rule.status === "active" ? "status-verified" : "status-paused"}`}>
                    {rule.status}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <ModuleLock title="Automation Rules" planName={plan.name} />
      )}

      {/* API & Webhooks Grid */}
      {plan.capabilities.apiAccess ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", gap: "var(--space-6)" }}>
          {/* API Tokens */}
          <section className="card" style={{ padding: "var(--space-6)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
              <div>
                <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Developer API Tokens</h2>
                <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                  Authenticate programmatic outreach requests.
                </p>
              </div>
              <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
            </div>

            <form
              className="form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void submit({
                  action: "createApiToken",
                  name: String(form.get("name") || "")
                });
                event.currentTarget.reset();
              }}
            >
              <div style={{ display: "flex", gap: 10 }}>
                <input name="name" placeholder="Token label (e.g. Zapier / CRM sync)" required style={{ flex: 1 }} />
                <button className="primary-button" type="submit" disabled={isSubmitting || isPending} style={{ flexShrink: 0 }}>
                  Generate
                </button>
              </div>
            </form>

            {data.workspace.apiTokens.length > 0 && (
              <div style={{ marginTop: "var(--space-4)", display: "grid", gap: 6 }}>
                {data.workspace.apiTokens.map((token) => (
                  <div
                    key={token.id}
                    style={{
                      padding: "8px 12px",
                      background: "var(--surface-secondary)",
                      borderRadius: "var(--radius-sm)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>{token.name}</span>
                    <code style={{ fontSize: "0.78rem", background: "var(--surface)", padding: "2px 6px", borderRadius: 4, border: "1px solid var(--border-subtle)" }}>
                      {token.token.slice(0, 10)}...
                    </code>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Webhooks */}
          <section className="card" style={{ padding: "var(--space-6)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
              <div>
                <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Webhook Subscriptions</h2>
                <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                  Real-time HTTP push events for campaign deliveries.
                </p>
              </div>
              <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
            </div>

            <form
              className="form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void submit({
                  action: "createWebhook",
                  label: String(form.get("label") || ""),
                  url: String(form.get("url") || ""),
                  eventType: String(form.get("eventType") || ""),
                  status: String(form.get("status") || "active")
                });
                event.currentTarget.reset();
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input name="label" placeholder="Label, e.g. Slack bot" required />
                <input name="eventType" placeholder="e.g. email.replied" required />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input name="url" placeholder="https://api.yourdomain.com/webhooks" required style={{ flex: 1 }} />
                <select name="status" defaultValue="active" style={{ width: 100 }}>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
              <button className="primary-button" type="submit" disabled={isSubmitting || isPending} style={{ alignSelf: "start" }}>
                Add Webhook
              </button>
            </form>

            {data.workspace.webhookEndpoints.length > 0 && (
              <div style={{ marginTop: "var(--space-4)", display: "grid", gap: 6 }}>
                {data.workspace.webhookEndpoints.map((webhook) => (
                  <div
                    key={webhook.id}
                    style={{
                      padding: "8px 12px",
                      background: "var(--surface-secondary)",
                      borderRadius: "var(--radius-sm)",
                      fontSize: "0.82rem",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center"
                    }}
                  >
                    <div>
                      <strong>{webhook.label}</strong> ({webhook.eventType})
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{webhook.url}</div>
                    </div>
                    <span className={`status ${webhook.status === "active" ? "status-verified" : "status-paused"}`}>
                      {webhook.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <ModuleLock title="API and Webhooks" planName={plan.name} />
      )}

      {/* White-Label Reports */}
      {plan.capabilities.whiteLabelReports ? (
        <section className="card" style={{ padding: "var(--space-6)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>White-Label Client Reports</h2>
              <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
                Generate unbranded, high-polish campaign audit deliverables for agency clients.
              </p>
            </div>
            <span className="status status-verified" style={{ fontSize: "0.72rem" }}>Active</span>
          </div>

          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void submit({
                action: "createReport",
                clientName: String(form.get("clientName") || ""),
                brandName: String(form.get("brandName") || ""),
                summary: String(form.get("summary") || ""),
                status: String(form.get("status") || "draft")
              });
              event.currentTarget.reset();
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "var(--space-4)" }}>
              <div>
                <label htmlFor="clientName" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Client Account
                </label>
                <input id="clientName" name="clientName" placeholder="e.g. Apex Partners LLC" required />
              </div>
              <div>
                <label htmlFor="brandName" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Agency Brand Header
                </label>
                <input id="brandName" name="brandName" placeholder="e.g. GrowthCore Media" required />
              </div>
              <div>
                <label htmlFor="reportStatus" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                  Status
                </label>
                <select id="reportStatus" name="status" defaultValue="draft">
                  <option value="draft">Draft</option>
                  <option value="ready">Ready for Distribution</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="repSummary" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                Executive Summary
              </label>
              <textarea id="repSummary" name="summary" rows={3} placeholder="Key deliverability milestones and meeting conversion notes..." required />
            </div>

            <button className="primary-button" type="submit" disabled={isSubmitting || isPending} style={{ alignSelf: "start" }}>
              {isPending ? "Generating Draft..." : "Generate Report Draft"}
            </button>
          </form>

          {data.workspace.reports.length > 0 ? (
            <div style={{ marginTop: "var(--space-6)", display: "grid", gap: "var(--space-3)" }}>
              <h3 style={{ fontSize: "0.88rem", fontWeight: 700, margin: 0 }}>Generated Reports</h3>
              {data.workspace.reports.map((report) => (
                <div
                  key={report.id}
                  style={{
                    padding: "var(--space-3) var(--space-4)",
                    background: "var(--surface)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-sm)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 650, fontSize: "0.9rem", color: "var(--text)" }}>{report.clientName}</span>
                    <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginLeft: 6 }}>via {report.brandName}</span>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 2 }}>{report.summary}</div>
                  </div>
                  <span className={`status ${report.status === "ready" ? "status-verified" : "status-paused"}`}>
                    {report.status}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <ModuleLock title="White-Label Reports" planName={plan.name} />
      )}
    </div>
  );
}
