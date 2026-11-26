"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { FormError, FormSuccess } from "@/components/form-error";
import { apiClient, ApiError } from "@/lib/api-client";

export function LoginPageClient() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const next = searchParams.get("next");
    const reset = searchParams.get("reset");
    const errorParam = searchParams.get("error");
    if (!next || !next.startsWith("/")) {
      setNextPath(null);
    } else {
      setNextPath(next.startsWith("//") ? null : next);
    }

    if (reset === "success") {
      setSuccess("Password updated successfully. You can log in now.");
    }
    if (errorParam) {
      setError(decodeURIComponent(errorParam));
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "");
    const password = String(formData.get("password") || "");

    try {
      const payload = await apiClient("/api/auth/login", {
        method: "POST",
        credentials: "include",
        body: { email, password }
      });

      const redirectTo =
        nextPath ||
        (typeof payload.redirectTo === "string" && payload.redirectTo) ||
        "/onboarding";

      await new Promise((resolve) => setTimeout(resolve, 100));
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Network error — please check your connection and try again.");
      }
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="login-heading">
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
          <h1 id="login-heading" style={{ fontSize: "1.65rem", marginBottom: 6 }}>
            Sign in to PaceReach
          </h1>
          <p className="muted" style={{ fontSize: "0.92rem", margin: 0 }}>
            Enter your credentials to access your outreach workspace.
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
              defaultValue=""
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="password" style={{ marginBottom: 0 }}>Password</label>
              <Link href="/forgot-password" style={{ fontSize: "0.82rem", fontWeight: 500 }}>
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              name="password"
              type="password"
              minLength={8}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              style={{ marginTop: 6 }}
              defaultValue=""
            />
          </div>

          <FormError error={error} />
          <FormSuccess message={success} />

          <button
            type="submit"
            disabled={loading}
            className="primary-button"
            style={{ width: "100%", justifyContent: "center", padding: "12px", marginTop: 4 }}
          >
            {loading ? "Signing in..." : "Sign in to Dashboard →"}
          </button>
        </form>

        <p className="muted" style={{ textAlign: "center", marginTop: 24, fontSize: "0.88rem" }}>
          Don&apos;t have an account?{" "}
          <Link
            href={nextPath ? `/signup?next=${encodeURIComponent(nextPath)}` : "/signup"}
            style={{ fontWeight: 600 }}
          >
            Create account
          </Link>
        </p>
      </section>
    </main>
  );
}
