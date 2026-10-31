"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";

export function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = useMemo(() => params?.get("token") || "", [params]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") || "");
    const confirmPassword = String(formData.get("confirmPassword") || "");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ token, password })
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "Password reset failed");
      }

      router.replace("/login?reset=success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed");
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div style={{ marginTop: 16 }}>
        <div className="error">This password reset link is missing or invalid.</div>
        <p className="muted" style={{ marginTop: 12, textAlign: "center" }}>
          Request a new recovery link from{" "}
          <Link href="/forgot-password" style={{ fontWeight: 600 }}>
            forgot password
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <form className="form-grid" onSubmit={onSubmit} style={{ marginTop: 18 }}>
      <div>
        <label htmlFor="password">New password</label>
        <input
          id="password"
          name="password"
          type="password"
          minLength={8}
          required
          autoComplete="new-password"
          placeholder="••••••••"
        />
      </div>

      <div>
        <label htmlFor="confirmPassword">Confirm new password</label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          minLength={8}
          required
          autoComplete="new-password"
          placeholder="••••••••"
        />
      </div>

      {error && <div className="error">{error}</div>}

      <button
        type="submit"
        disabled={loading}
        style={{ width: "100%", padding: "12px", marginTop: 4 }}
      >
        {loading ? "Updating password..." : "Set New Password →"}
      </button>
    </form>
  );
}
