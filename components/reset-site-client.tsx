"use client";

import { useState } from "react";

export function ResetSiteClient() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onReset() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/debug/reset-site", { method: "POST" });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error || "Reset failed");
      }
      window.location.href = "/login";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <h1>Reset site data</h1>
        <p className="muted">
          Clears cookies and local storage for this site, then returns you to login. Use this if the app UI breaks after
          updates.
        </p>

        {error && <div className="error">{error}</div>}

        <button type="button" onClick={onReset} disabled={loading} style={{ marginTop: 14 }}>
          {loading ? "Resetting..." : "Reset Now"}
        </button>
      </section>
    </main>
  );
}
