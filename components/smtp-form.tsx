"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { FormError, FormSuccess } from "@/components/form-error";
import { getGmailOAuthErrorMessage } from "@/lib/gmail-oauth";

type SmtpAccount = {
  id?: string | undefined;
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  secure: boolean;
};

type StoredSmtpAccount = Omit<SmtpAccount, "password"> & {
  userId?: string;
  status?: string;
};

type SmtpProviderType = "gmail" | "smtp";

const initialState: SmtpAccount = {
  host: "gmail",
  port: 443,
  username: "",
  password: "",
  fromEmail: "",
  secure: true
};

export function SmtpForm() {
  const [form, setForm] = useState<SmtpAccount>(initialState);
  const [provider, setProvider] = useState<SmtpProviderType>("gmail");
  const [smtpAccounts, setSmtpAccounts] = useState<StoredSmtpAccount[]>([]);
  const [inboxLimit, setInboxLimit] = useState(1);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const actionSeqRef = useRef(0);

  async function load() {
    try {
      const response = await fetch("/api/inboxes", { cache: "no-store" });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        setError(errPayload?.error || "Failed to load inbox settings. Please refresh.");
        return;
      }

      const payload = await response.json();
      setSmtpAccounts(payload.smtpAccounts || []);
      setInboxLimit(payload.inboxLimit || 1);
    } catch {
      setError("Failed to load inbox settings. Please refresh.");
    }
  }

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const success = params.get("success");
    const errorParam = params.get("error");
    if (success === "gmail_connected") {
      setMessage("Gmail account connected successfully via official Google OAuth!");
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (errorParam) {
      if (errorParam === "inbox_limit_exceeded") {
        setError("Your plan allows only 1 inbox (Lite) or 2 inboxes (Starter). Upgrade to add more.");
      } else {
        setError(getGmailOAuthErrorMessage(decodeURIComponent(errorParam)));
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  function selectProvider(p: SmtpProviderType) {
    setProvider(p);
    setTestResult(null);
    setError(null);
    if (p === "gmail") {
      setForm((prev) => ({
        ...prev,
        host: "gmail",
        port: 443,
        secure: true,
        username: prev.fromEmail || "gmail",
        password: ""
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        host: "",
        port: 587,
        secure: false,
        username: "",
        password: ""
      }));
    }
  }

  function resetForm() {
    setForm(initialState);
    setProvider("gmail");
    setTestResult(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || testingId || deletingId) return;
    actionSeqRef.current += 1;
    setError(null);
    setMessage(null);
    setTestResult(null);
    setLoading(true);

    try {
      const response = await fetch("/api/inboxes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(form)
      });

      const payload = await response.json();
      setLoading(false);

      if (!response.ok) {
        setError(payload.error || "Failed to save inbox settings");
        return;
      }

      setMessage(payload.message || "Inbox saved.");
      resetForm();
      await load();
    } catch {
      setLoading(false);
      setError("Network error — please check your connection and try again.");
    }
  }

  async function onDelete(id: string) {
    if (deletingId || testingId || loading) return;
    actionSeqRef.current += 1;
    setDeletingId(id);
    setError(null);
    setMessage(null);
    setTestResult(null);

    try {
      const response = await fetch(`/api/inboxes?id=${encodeURIComponent(id)}`, {
        method: "DELETE"
      });

      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Failed to remove mailbox");
        return;
      }

      setMessage("Mailbox removed successfully.");
      await load();
    } catch {
      setError("Network error — failed to remove mailbox.");
    } finally {
      setDeletingId(null);
    }
  }

  async function onTestEmail(id: string) {
    if (testingId || deletingId || loading) return;
    const seq = ++actionSeqRef.current;
    setTestingId(id);
    setTestResult(null);
    setError(null);

    try {
      const response = await fetch("/api/inboxes/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id })
      });

      const payload = await response.json();
      if (actionSeqRef.current !== seq) return;

      if (response.ok && payload.success) {
        setTestResult({
          success: true,
          message: payload.message || "Test email dispatched successfully to your account!"
        });
      } else {
        setTestResult({
          success: false,
          message: payload.error || "Failed to send test email. Please check authorization."
        });
      }
    } catch {
      if (actionSeqRef.current !== seq) return;
      setTestResult({
        success: false,
        message: "Network error during test dispatch."
      });
    } finally {
      setTestingId((current) => (current === id ? null : current));
    }
  }

  const isEditing = Boolean(form.id);
  const connectedCount = smtpAccounts.filter(a => a.host !== "resend" && a.host !== "pacereach-resend").length;
  const remainingSlots = Math.max(0, inboxLimit - connectedCount);

  return (
    <div style={{ display: "grid", gap: "20px" }}>
      {/* Allocation status strip */}
      <section className="cockpit-secondary-strip" style={{ marginBottom: 0 }}>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Authorized Inboxes</span>
          <div className="pill-metric-row">
            <span className="pill-val">{connectedCount} / {inboxLimit}</span>
            <span className="pill-tag">{connectedCount >= inboxLimit ? "Capacity full" : `${remainingSlots} slot available`}</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Supported Protocols</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ fontSize: "1.05rem" }}>OAuth & SMTP</span>
            <span className="pill-tag" style={{ color: "var(--success)" }}>TLS / SSL 1.3</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Sending Health</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ color: "var(--success)" }}>Optimal</span>
            <span className="pill-tag">Verified</span>
          </div>
        </div>
        <div className="cockpit-stat-pill">
          <span className="pill-label">Plan Allocation</span>
          <div className="pill-metric-row">
            <span className="pill-val" style={{ fontSize: "1.05rem" }}>{inboxLimit === 1 ? "Lite (1 Inbox)" : "Starter (2 Inboxes)"}</span>
            <span className="pill-tag">{inboxLimit === 1 ? "Rotate with Starter" : "Multi-mailbox"}</span>
          </div>
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", gap: "20px", alignItems: "start" }}>
        {/* Connect Inbox Form */}
        <section className="card">
          <div className="link-row" style={{ justifyContent: "space-between", marginBottom: "16px" }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: 2 }}>
                {isEditing ? "Edit Sending Account" : "Connect Mailbox"}
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                Authorized mailboxes are used to dispatch sequences with human-grade inbox placement.
              </p>
            </div>
            {isEditing ? (
              <button type="button" className="ghost-button" onClick={resetForm}>
                Cancel
              </button>
            ) : null}
          </div>

          <form className="form-grid" onSubmit={onSubmit}>
            <div>
              <label style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: 8 }}>
                Select Sending Protocol
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={provider === "gmail" ? "primary-button" : "ghost-button"}
                  style={{ padding: "7px 14px", fontSize: "0.84rem" }}
                  onClick={() => selectProvider("gmail")}
                >
                  Gmail API <span className="pill pill-burgundy" style={{ marginLeft: 6, fontSize: "0.7rem" }}>Recommended</span>
                </button>
                <button
                  type="button"
                  className={provider === "smtp" ? "primary-button" : "ghost-button"}
                  style={{ padding: "7px 14px", fontSize: "0.84rem" }}
                  onClick={() => selectProvider("smtp")}
                >
                  Custom SMTP
                </button>
              </div>

              <p className="muted" style={{ marginTop: 6, fontSize: "0.8rem" }}>
                {provider === "gmail" && "Native Google OAuth connects with high-trust sender reputation via Google Cloud API."}
                {provider === "smtp" && "Standard SMTP relay works with any provider (Amazon SES, SendGrid, Mailgun, Zoho, etc.)."}
              </p>
            </div>

            {provider === "gmail" && (
              <div
                style={{
                  padding: "20px 16px",
                  border: "1px dashed var(--border)",
                  borderRadius: "var(--radius)",
                  textAlign: "center",
                  background: "var(--surface-secondary)"
                }}
              >
                <div style={{ maxWidth: 360, margin: "0 auto" }}>
                  <p className="muted" style={{ fontSize: "0.85rem", marginBottom: 14 }}>
                    Zero-password authorization. Authenticate directly through Google OAuth 2.0 consent screen.
                  </p>
                  <button
                    type="button"
                    className="primary-button"
                    style={{
                      width: "100%",
                      padding: "10px",
                      justifyContent: "center",
                      display: "flex",
                      alignItems: "center",
                      gap: 10
                    }}
                    onClick={() => {
                      window.location.href = "/api/auth/oauth/google?mode=connect";
                    }}
                    disabled={!isEditing && remainingSlots <= 0}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                      <path
                        fill="#FFFFFF"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#FFFFFF"
                        opacity="0.9"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FFFFFF"
                        opacity="0.8"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                      />
                      <path
                        fill="#FFFFFF"
                        opacity="0.9"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                      />
                    </svg>
                    <span>{!isEditing && remainingSlots <= 0 ? "Inbox Limit Reached" : "Authorize with Google →"}</span>
                  </button>
                </div>
              </div>
            )}

            {provider === "smtp" && (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 10 }}>
                  <div>
                    <label htmlFor="smtpHost" style={{ fontSize: "0.85rem" }}>SMTP Host</label>
                    <input
                      id="smtpHost"
                      type="text"
                      placeholder="e.g. smtp.mailgun.org"
                      value={form.host}
                      onChange={(e) => setForm(prev => ({ ...prev, host: e.target.value }))}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="smtpPort" style={{ fontSize: "0.85rem" }}>Port</label>
                    <input
                      id="smtpPort"
                      type="number"
                      placeholder="587"
                      value={form.port}
                      onChange={(e) => setForm(prev => ({ ...prev, port: Number(e.target.value) || 587 }))}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="fromEmail" style={{ fontSize: "0.85rem" }}>From Email / Reply-To</label>
                  <input
                    id="fromEmail"
                    type="email"
                    placeholder="sales@yourdomain.com"
                    value={form.fromEmail}
                    onChange={(e) => setForm(prev => ({ ...prev, fromEmail: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="smtpUser" style={{ fontSize: "0.85rem" }}>SMTP Username</label>
                  <input
                    id="smtpUser"
                    type="text"
                    placeholder="SMTP login or user@domain.com"
                    value={form.username}
                    onChange={(e) => setForm(prev => ({ ...prev, username: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <label htmlFor="smtpPassword" style={{ fontSize: "0.85rem" }}>SMTP Password</label>
                  <input
                    id="smtpPassword"
                    type="password"
                    placeholder="••••••••••••"
                    value={form.password}
                    onChange={(e) => setForm(prev => ({ ...prev, password: e.target.value }))}
                    required={!isEditing}
                  />
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                  <input
                    type="checkbox"
                    id="smtpSecure"
                    checked={form.secure}
                    onChange={(e) => setForm(prev => ({ ...prev, secure: e.target.checked }))}
                    style={{ width: "auto", margin: 0 }}
                  />
                  <label htmlFor="smtpSecure" style={{ fontSize: "0.84rem", margin: 0, cursor: "pointer" }}>
                    Enable SSL/TLS (recommended for port 465; uncheck for STARTTLS on port 587)
                  </label>
                </div>
              </>
            )}

            <FormError error={error} />
            <FormSuccess message={message} />

            {provider !== "gmail" && (
              <button
                type="submit"
                className="primary-button"
                disabled={loading || (!isEditing && remainingSlots <= 0)}
              >
                {loading ? "Verifying & Saving..." : isEditing ? "Update Inbox" : "Verify & Save Inbox"}
              </button>
            )}

            {!isEditing && remainingSlots === 0 && (
              <p className="muted" style={{ color: "var(--warning)", fontSize: "0.82rem", margin: 0 }}>
                Your current plan has reached its inbox allocation limit. Remove an inbox or upgrade to connect additional accounts.
              </p>
            )}
          </form>
        </section>

        {/* Connected Inboxes Table */}
        <section className="card">
          <div className="link-row" style={{ justifyContent: "space-between", marginBottom: "14px", flexWrap: "wrap", gap: 8 }}>
            <div>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: 2 }}>Active Sending Mailboxes</h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                Connected accounts currently authorized for automated campaign delivery.
              </p>
            </div>
            {testResult && (
              <span className={testResult.success ? "success" : "error"} style={{ padding: "4px 8px", fontSize: "0.78rem", margin: 0 }}>
                {testResult.message}
              </span>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mailbox Address</th>
                  <th>Protocol</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {smtpAccounts.filter(a => a.host !== "resend" && a.host !== "pacereach-resend").length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: "28px 16px" }}>
                      <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                        No mailboxes connected yet. Authorize with Google or connect Custom SMTP on the left to start sending.
                      </p>
                    </td>
                  </tr>
                ) : null}

                {smtpAccounts.filter(a => a.host !== "resend" && a.host !== "pacereach-resend").map((account) => {
                  const isGmailAccount = account.host === "gmail" || account.host === "gmail-api";
                  const isReconnect = account.status === "Reconnect required";
                  return (
                    <tr key={account.id || account.fromEmail}>
                      <td data-label="Mailbox Address" style={{ fontWeight: 600 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: "50%",
                              background: account.status === "Connected" || !account.status ? "var(--success)" : "var(--warning)",
                              display: "inline-block",
                              flexShrink: 0
                            }}
                          />
                          <span>{account.fromEmail}</span>
                        </div>
                      </td>
                      <td data-label="Protocol">
                        <span className="pill" style={{ fontSize: "0.74rem" }}>
                          {isGmailAccount ? "Google API" : `SMTP (${account.host})`}
                        </span>
                      </td>
                      <td data-label="Status">
                        {(account.status === "Connected" || !account.status) && (
                          <span className="status COMPLETED">Active</span>
                        )}
                        {account.status === "Reconnect required" && (
                          <span className="status" style={{ background: "var(--warning-bg)", color: "var(--warning-text)", borderColor: "var(--warning-border)" }}>
                            Reconnect
                          </span>
                        )}
                        {account.status === "Disconnected" && (
                          <span className="status DRAFT">Disconnected</span>
                        )}
                      </td>
                      <td data-label="Actions" style={{ textAlign: "right" }}>
                        <div className="link-row" style={{ justifyContent: "flex-end", gap: 6 }}>
                          {isReconnect ? (
                            <button
                              type="button"
                              style={{ padding: "4px 9px", fontSize: "0.78rem", background: "var(--warning)" }}
                              onClick={() => { window.location.href = "/api/auth/oauth/google?mode=connect"; }}
                            >
                              Reconnect
                            </button>
                          ) : null}
                          {account.id ? (
                            <>
                              {!(account.host === "gmail" || account.host === "gmail-api") ? (
                                <button
                                  type="button"
                                  className="ghost-button"
                                  style={{ padding: "4px 9px", fontSize: "0.78rem" }}
                                  onClick={() => {
                                    actionSeqRef.current += 1;
                                    setTestResult(null);
                                    setError(null);
                                    setProvider("smtp");
                                    setForm({
                                      id: account.id,
                                      host: account.host,
                                      port: account.port || 587,
                                      secure: account.secure,
                                      username: account.username || account.fromEmail,
                                      password: "",
                                      fromEmail: account.fromEmail
                                    });
                                    window.scrollTo({ top: 0, behavior: "smooth" });
                                  }}
                                >
                                  Edit
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="ghost-button"
                                style={{ padding: "4px 9px", fontSize: "0.78rem" }}
                                onClick={() => void onTestEmail(account.id!)}
                                disabled={Boolean(testingId) || deletingId === account.id || loading || isReconnect}
                                aria-busy={testingId === account.id}
                              >
                                {testingId === account.id ? "Testing..." : "Test Send"}
                              </button>
                              <button
                                type="button"
                                className="ghost-button"
                                style={{ padding: "4px 9px", fontSize: "0.78rem", color: "var(--error)" }}
                                disabled={deletingId === account.id}
                                onClick={() => void onDelete(account.id!)}
                              >
                                {deletingId === account.id ? "Removing..." : "Remove"}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
