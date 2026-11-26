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
