"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState, useRef } from "react";
import Script from "next/script";
import { LEGAL_ACCEPTANCE_VERSION, PRIVACY_POLICY_VERSION, TERMS_OF_SERVICE_VERSION } from "@/lib/legal";
import { FormError } from "@/components/form-error";
import { apiClient, ApiError } from "@/lib/api-client";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export function SignupPageClient({ nonce }: { nonce?: string | undefined }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [startedAt] = useState(() => Date.now());

  const [mounted, setMounted] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState<string | null>(null);
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const isRenderedRef = useRef(false);

  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const isProduction = process.env.NODE_ENV === "production";
  const turnstileRequired = isProduction || !!siteKey;
  const configError = turnstileRequired && !siteKey;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const next = searchParams.get("next");
    const errorParam = searchParams.get("error");
    if (!next || !next.startsWith("/")) {
      setNextPath(null);
    } else {
      setNextPath(next.startsWith("//") ? null : next);
    }

    if (errorParam) {
      const message =
        errorParam === "legal_acceptance_required"
          ? "You must accept both the Terms of Service and Privacy Policy to create an account."
          : decodeURIComponent(errorParam);
      setError(message);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;
    if (!turnstileRequired || !siteKey) {
      if (!isProduction && turnstileRequired && !siteKey) {
        console.warn("Turnstile is required but NEXT_PUBLIC_TURNSTILE_SITE_KEY is missing.");
      }
      return;
    }

    let active = true;
    let interval: NodeJS.Timeout | null = null;

    const initTurnstile = () => {
      if (!active) return;
      if (!window.turnstile) {
        if (!isProduction) {
          console.warn("Turnstile global object not available during initialization.");
        }
        return;
      }
      if (!turnstileContainerRef.current) {
        if (!isProduction) {
          console.warn("Turnstile container ref is not available.");
        }
        return;
      }
      if (isRenderedRef.current) {
        return;
      }

      try {
        isRenderedRef.current = true;
        const id = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: siteKey,
          callback: (token: string) => {
            setCaptchaToken(token);
            setTurnstileError(null);
          },
          "expired-callback": () => {
            setCaptchaToken(null);
            if (widgetIdRef.current && window.turnstile) {
              try {
                window.turnstile.reset(widgetIdRef.current);
              } catch (e) {
                if (!isProduction) {
                  console.warn("Error resetting expired Turnstile widget:", e);
                }
              }
            }
          },
          "error-callback": () => {
            setCaptchaToken(null);
            setTurnstileError("Security verification failed. Please try again.");
            if (widgetIdRef.current && window.turnstile) {
              try {
                window.turnstile.reset(widgetIdRef.current);
              } catch (e) {
                if (!isProduction) {
                  console.warn("Error resetting failed Turnstile widget:", e);
                }
              }
            }
          },
        });
        widgetIdRef.current = id;
      } catch (err) {
        isRenderedRef.current = false;
        if (!isProduction) {
          console.warn("Turnstile rendering failed:", err);
        }
      }
    };

    if (window.turnstile) {
      initTurnstile();
    } else {
      const startTime = Date.now();
      interval = setInterval(() => {
        if (window.turnstile) {
          if (interval) clearInterval(interval);
          initTurnstile();
        } else if (Date.now() - startTime > 10000) {
          if (interval) clearInterval(interval);
          setScriptFailed(true);
          if (!isProduction) {
            console.warn("Turnstile failed to load: global object timed out after 10s.");
          }
        }
      }, 100);
    }

    return () => {
      active = false;
      if (interval) clearInterval(interval);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch (e) {
          if (!isProduction) {
            console.warn("Error removing Turnstile widget on cleanup:", e);
          }
        }
      }
      widgetIdRef.current = null;
      isRenderedRef.current = false;
    };
  }, [mounted, siteKey, turnstileRequired, scriptLoaded, isProduction]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    if (turnstileRequired && !siteKey) {
      setError("Security check configuration is missing. Please contact administration.");
      setLoading(false);
      return;
    }

    if (turnstileRequired && !captchaToken) {
      setError("Please complete the security verification.");
      setLoading(false);
      return;
    }

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "");
    const password = String(formData.get("password") || "");
    const acceptedTerms = formData.get("acceptedTerms") === "on";
    const acceptedPrivacy = formData.get("acceptedPrivacy") === "on";

    try {
      const payload = await apiClient("/api/auth/signup", {
        method: "POST",
        credentials: "include",
        body: {
          email,
          password,
          acceptedTerms,
          acceptedPrivacy,
          termsVersion: TERMS_OF_SERVICE_VERSION,
          privacyVersion: PRIVACY_POLICY_VERSION,
          legalVersion: LEGAL_ACCEPTANCE_VERSION,
          honeypot: String(formData.get("website_hp") || ""),
          startedAt,
          captchaToken: captchaToken || undefined
        }
      });

      const redirectTo =
        nextPath ||
        (typeof payload.redirectTo === "string" && payload.redirectTo) ||
        "/onboarding";

      await new Promise((resolve) => setTimeout(resolve, 100));
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.reset(widgetIdRef.current);
        } catch (e) {
          if (!isProduction) {
            console.warn("Error resetting Turnstile widget:", e);
          }
        }
      }
      setCaptchaToken(null);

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

  function startGoogleSignup() {
    setError(null);
    if (!acceptedTerms || !acceptedPrivacy) {
      setError("You must accept both the Terms of Service and Privacy Policy to create an account.");
      return;
    }

    const params = new URLSearchParams({
      mode: "signup",
      acceptedTerms: "true",
      acceptedPrivacy: "true",
      termsVersion: TERMS_OF_SERVICE_VERSION,
      privacyVersion: PRIVACY_POLICY_VERSION,
      legalVersion: LEGAL_ACCEPTANCE_VERSION
    });
    if (nextPath) {
      params.set("next", nextPath);
    }
    window.location.href = `/api/auth/oauth/google?${params.toString()}`;
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="signup-heading">
        <div style={{ textAlign: "center", marginBottom: 20 }}>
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
          <h1 id="signup-heading" style={{ fontSize: "1.65rem", marginBottom: 6 }}>
            Create your account
          </h1>
          <p className="muted" style={{ fontSize: "0.92rem", margin: 0 }}>
            Get your first cold outreach campaign live in under 10 minutes.
          </p>
        </div>

        <form className="form-grid" onSubmit={onSubmit}>
          <input
            name="website_hp"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{ display: "none" }}
            defaultValue=""
          />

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
            <label htmlFor="password">Password (minimum 8 characters)</label>
            <input
              id="password"
              name="password"
              type="password"
              minLength={8}
              required
              autoComplete="new-password"
              placeholder="••••••••"
              defaultValue=""
            />
          </div>

          <div style={{ display: "grid", gap: "10px", margin: "6px 0" }}>
            <label className="consent-checkbox-row">
              <input
                name="acceptedTerms"
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
              />
              <span className="muted" style={{ fontSize: "0.85rem" }}>
                I agree to the <Link href="/terms" target="_blank">Terms of Service</Link>
              </span>
            </label>

            <label className="consent-checkbox-row">
              <input
                name="acceptedPrivacy"
                type="checkbox"
                required
                checked={acceptedPrivacy}
                onChange={(event) => setAcceptedPrivacy(event.target.checked)}
              />
              <span className="muted" style={{ fontSize: "0.85rem" }}>
                I agree to the <Link href="/privacy" target="_blank">Privacy Policy</Link>
              </span>
            </label>
          </div>

          <p className="muted" style={{ fontSize: "0.78rem", lineHeight: 1.4 }}>
            Policy version: <strong>{LEGAL_ACCEPTANCE_VERSION}</strong>. Essential cookies enabled for authentication and session security.
          </p>

          <div style={{ minHeight: "65px", margin: "6px 0", display: "flex", justifyContent: "center", flexDirection: "column", alignItems: "center" }}>
            {mounted && scriptFailed ? (
              <FormError error="Security verification failed to load. Please refresh or disable blockers." />
            ) : (
              <div ref={turnstileContainerRef} />
            )}
          </div>

          {mounted && configError && (
            <FormError error="Security check configuration is missing. Please contact administration." />
          )}

          {turnstileError && <FormError error={turnstileError} />}
          <FormError error={error} />

          <button
            type="submit"
            disabled={loading || (mounted && configError)}
            className="primary-button"
            style={{ width: "100%", justifyContent: "center", padding: "12px", marginTop: 4 }}
          >
            {loading ? "Creating account..." : "Create Free Account →"}
          </button>
        </form>

        <div style={{ display: "flex", alignItems: "center", margin: "18px 0", gap: "12px" }}>
          <hr style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", margin: 0 }} />
          <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
            or continue with
          </span>
          <hr style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", margin: 0 }} />
        </div>

        <button
          type="button"
          className="ghost-button"
          onClick={startGoogleSignup}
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
          <span>Sign up with Google</span>
        </button>

        <p className="muted" style={{ textAlign: "center", marginTop: 20, fontSize: "0.88rem" }}>
          Already registered?{" "}
          <Link
            href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login"}
            style={{ fontWeight: 600 }}
          >
            Sign in
          </Link>
        </p>
      </section>

      {mounted && turnstileRequired && siteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          nonce={nonce}
          onReady={() => {
            setScriptLoaded(true);
            setScriptFailed(false);
          }}
          onError={() => {
            setScriptFailed(true);
            if (!isProduction) {
              console.warn("Turnstile script failed to load.");
            }
          }}
        />
      )}
    </main>
  );
}
