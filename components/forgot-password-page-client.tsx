"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export function ForgotPasswordPageClient() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "");

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email })
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Failed to send reset link");
      }

      setMessage(payload?.message || "If that account exists, a reset link has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reset link");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="forgot-heading">
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 40,
              height: 40,
              borderRadius: 10,
              background: "linear-gradient(135deg, #80142B 0%, #4F0916 100%)",
              color: "#FFFFFF",
              fontSize: "1.2rem",
              fontWeight: 800,
              marginBottom: 12,
              boxShadow: "0 4px 12px rgba(128, 20, 43, 0.25)"
            }}
          >
            P
          </div>
          <h1 id="forgot-heading" style={{ fontSize: "1.65rem", marginBottom: 6 }}>
            Reset your password
          </h1>
          <p className="muted" style={{ fontSize: "0.92rem", margin: 0 }}>
            Enter your account email and we’ll send a secure password recovery link.
          </p>
        </div>

        <form className="form-grid" onSubmit={onSubmit}>
          <div>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@company.com"
            />
          </div>

          {error ? <div className="error">{error}</div> : null}
          {message ? <div className="success">{message}</div> : null}

          <button
            type="submit"
            disabled={loading}
            style={{ width: "100%", padding: "12px", marginTop: 4 }}
          >
            {loading ? "Sending reset link..." : "Send Recovery Link →"}
          </button>
        </form>

        <p className="muted" style={{ textAlign: "center", marginTop: 24, fontSize: "0.88rem" }}>
          Remember your credentials?{" "}
          <Link href="/login" style={{ fontWeight: 600 }}>
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
