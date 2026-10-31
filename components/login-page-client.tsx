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

  function startGoogleOAuth() {
    const params = new URLSearchParams({ mode: "login" });
    if (nextPath) {
      params.set("next", nextPath);
    }
    window.location.href = `/api/auth/oauth/google?${params.toString()}`;
  }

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

        <div style={{ display: "flex", alignItems: "center", margin: "20px 0", gap: "12px" }}>
          <hr style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", margin: 0 }} />
          <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
            or continue with
          </span>
          <hr style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", margin: 0 }} />
        </div>

        <button
          type="button"
          className="ghost-button"
          onClick={startGoogleOAuth}
          disabled={loading}
          style={{ width: "100%", padding: "11px", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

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
