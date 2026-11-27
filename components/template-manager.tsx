"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Template = {
  id: string;
  name: string;
  subject: string;
  message: string;
  isDefault: boolean;
};

export function TemplateManager() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isLite, setIsLite] = useState(false);

  async function loadTemplates() {
    try {
      const response = await fetch("/api/templates", { cache: "no-store" });
      const payload = await response.json();
      if (response.ok) {
        setTemplates(payload.templates || []);
      } else if (response.status === 403) {
        setIsLite(true);
      }
    } catch {
      setError("Failed to load templates. Please refresh.");
    }
  }

  useEffect(() => {
    loadTemplates();
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, subject, message })
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(payload?.error || "Failed to save template");
        return;
      }

      setName("");
      setSubject("");
      setMessage("");
      await loadTemplates();
    } catch {
      setError("Network error — failed to save template.");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);

    try {
      const response = await fetch(`/api/templates?id=${encodeURIComponent(id)}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setError(payload?.error || "Failed to delete template");
        return;
      }
      await loadTemplates();
    } catch {
      setError("Network error — failed to delete template.");
    } finally {
      setDeletingId(null);
    }
  }

  if (isLite) {
    return (
      <div style={{ display: "flex", justifyContent: "center", padding: "var(--space-8) 0", width: "100%" }}>
        <section
          className="card"
          style={{
            padding: "var(--space-8)",
            textAlign: "center",
            maxWidth: 600,
            margin: "0 auto",
            border: "1px solid var(--border)",
            background: "linear-gradient(180deg, #FFFFFF 0%, #FAF9F5 100%)"
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              background: "var(--primary-soft)",
              color: "var(--primary)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "1.4rem",
              margin: "0 auto var(--space-4)"
            }}
          >
            📋
          </div>
          <span className="pill pill-burgundy" style={{ marginBottom: "var(--space-3)", display: "inline-block" }}>
            Starter Module
          </span>
          <h2 style={{ fontSize: "1.35rem", fontWeight: 700, marginBottom: "var(--space-2)" }}>Campaign Template Library</h2>
          <p className="muted" style={{ margin: "0 auto var(--space-6)", fontSize: "0.92rem", lineHeight: 1.6, maxWidth: 480 }}>
            Reusable outreach templates with dynamic merge variables (<code>{"{{name}}"}</code>, <code>{"{{company}}"}</code>) and instant playbook loading are included in the Starter plan.
          </p>
          <div style={{ display: "flex", justifyContent: "center", gap: 12 }}>
            <button
              type="button"
              className="primary-button"
              onClick={() => router.push("/payments")}
            >
              Upgrade to Starter ($19/mo) →
            </button>
          </div>
        </section>
      </div>
    );
  }

  function insertVariable(tag: string) {
    setMessage((prev) => (prev ? `${prev} ${tag}` : tag));
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
        gap: "var(--space-6)",
        alignItems: "start"
      }}
    >
      {/* Template Editor */}
      <section className="card" style={{ padding: "var(--space-6)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "var(--space-4)" }}>
          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Create Template</h2>
            <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
              Saved sequences can be inserted into any campaign builder flow.
            </p>
          </div>
          <span className="pill" style={{ fontSize: "0.75rem" }}>
            Drafting
          </span>
        </div>

        <form className="form-grid" onSubmit={onCreate}>
          <div>
            <label htmlFor="name" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
              Template Name
            </label>
            <input
              id="name"
              placeholder="e.g. Founder Outreach — Q3 Angle"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="subject" style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
              Subject Line
            </label>
            <input
              id="subject"
              placeholder="e.g. Quick question regarding {{company}}"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              required
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
              <label htmlFor="message" style={{ fontSize: "0.82rem", fontWeight: 600, margin: 0 }}>
                Message Body
              </label>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="ghost-button"
                  style={{ padding: "3px 8px", fontSize: "0.72rem", height: "auto" }}
                  onClick={() => insertVariable("{{name}}")}
                >
                  + {"{{name}}"}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  style={{ padding: "3px 8px", fontSize: "0.72rem", height: "auto" }}
                  onClick={() => insertVariable("{{company}}")}
                >
                  + {"{{company}}"}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  style={{ padding: "3px 8px", fontSize: "0.72rem", height: "auto" }}
                  onClick={() => insertVariable("{{title}}")}
                >
                  + {"{{title}}"}
                </button>
              </div>
            </div>
            <textarea
              id="message"
              rows={7}
              placeholder="Hi {{name}}, I noticed what your team is building at {{company}}..."
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              required
              style={{ lineHeight: 1.55 }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
              <p className="field-hint" style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>
                Tip: Keep cold openers under 125 words for maximum mobile readability.
              </p>
              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {message.trim() ? message.trim().split(/\s+/).length : 0} words
              </span>
            </div>
          </div>

          {error && <div className="error">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="primary-button"
            style={{ width: "100%", justifyContent: "center", marginTop: 4 }}
          >
            {loading ? "Saving Template..." : "Save to Template Library"}
          </button>
        </form>
      </section>

      {/* Saved Templates List */}
      <section className="card" style={{ padding: "var(--space-6)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "var(--space-4)" }}>
          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Template Library</h2>
            <p className="muted" style={{ fontSize: "0.85rem", marginTop: 2, margin: 0 }}>
              {templates.length} reusable sequence{templates.length === 1 ? "" : "s"} available.
            </p>
          </div>
          <span className="pill pill-burgundy" style={{ fontSize: "0.75rem" }}>
            {templates.length} Active
          </span>
        </div>

        {templates.length === 0 ? (
          <div
            style={{
              padding: "var(--space-8) var(--space-4)",
              textAlign: "center",
              border: "1px dashed var(--border-strong)",
              borderRadius: "var(--radius)"
            }}
          >
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
              No custom templates saved yet. Create your first sequence using the editor on the left.
            </p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "var(--space-3)" }}>
            {templates.map((template) => (
              <article
                key={template.id}
                style={{
                  padding: "var(--space-4)",
                  background: "var(--surface)",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border-subtle)",
                  display: "grid",
                  gap: "var(--space-2)"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 650, fontSize: "0.95rem", color: "var(--text)" }}>
                        {template.name}
                      </span>
                      {template.isDefault ? (
                        <span className="pill pill-burgundy" style={{ fontSize: "0.68rem", padding: "1px 6px" }}>
                          Default
                        </span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: 4, fontWeight: 500 }}>
                      Subject: &ldquo;{template.subject}&rdquo;
                    </div>
                  </div>
                  {!template.isDefault && (
                    <button
                      type="button"
                      className="ghost-button"
                      disabled={deletingId === template.id}
                      style={{
                        padding: "3px 8px",
                        fontSize: "0.75rem",
                        color: "var(--danger)",
                        borderColor: "transparent",
                        height: "auto"
                      }}
                      onClick={() => void onDelete(template.id)}
                    >
                      {deletingId === template.id ? "Deleting..." : "Delete"}
                    </button>
                  )}
                </div>

                <p
                  style={{
                    margin: 0,
                    fontSize: "0.82rem",
                    lineHeight: 1.5,
                    color: "var(--text-muted)",
                    background: "var(--surface-secondary)",
                    padding: "8px 12px",
                    borderRadius: "calc(var(--radius) - 2px)",
                    whiteSpace: "pre-wrap",
                    maxHeight: "100px",
                    overflowY: "auto"
                  }}
                >
                  {template.message}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
