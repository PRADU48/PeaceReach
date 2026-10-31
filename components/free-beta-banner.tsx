"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api-client";

type FreeBetaCapacity = {
  currentPublic: number;
  maxPublic: number;
  currentFounder: number;
  maxFounder: number;
  currentTotal: number;
  maxTotal: number;
};

type FreeBetaBannerProps = {
  enabled: boolean;
  isAuthenticated: boolean;
  hasFreeBeta: boolean;
  userPlanId: string | null;
  capacity: FreeBetaCapacity;
};

export function FreeBetaBanner({
  enabled,
  isAuthenticated,
  hasFreeBeta,
  userPlanId,
  capacity,
}: FreeBetaBannerProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!enabled) return null;

  const remainingPublic = Math.max(0, capacity.maxPublic - capacity.currentPublic);
  const isFull = remainingPublic <= 0;

  const handleActivate = async () => {
    if (!isAuthenticated) {
      const nextPath = "/pricing";
      router.push(`/login?next=${encodeURIComponent(nextPath)}`);
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await apiClient<{
        status: string;
        plan_type: string;
        seat_type: string;
        already_exists: boolean;
      }>("/api/free-beta/activate", {
        method: "POST",
      });

      if (response.already_exists) {
        setSuccess("You already have Free Beta access assigned to this account.");
      } else {
        setSuccess("🎉 Free Beta successfully claimed! Redirecting to your dashboard...");
        setTimeout(() => {
          router.push("/dashboard");
          router.refresh();
        }, 1500);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Failed to claim Free Beta. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      className="card free-beta-container"
      style={{
        border: "1.5px solid var(--primary)",
        background: "linear-gradient(180deg, var(--surface) 0%, var(--surface-secondary) 100%)",
        boxShadow: "var(--shadow-md)",
        marginBottom: "28px",
        display: "flex",
        flexDirection: "column",
        gap: "18px"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
            <span className="pill pill-burgundy" style={{ fontWeight: 700 }}>
              Exclusive Access
            </span>
            <span
              style={{
                color: isFull ? "var(--warning)" : "var(--success)",
                fontSize: "0.85rem",
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", backgroundColor: isFull ? "var(--warning)" : "var(--success)" }} />
              {isFull ? "Waitlist Open" : `${remainingPublic} Seats Remaining`}
            </span>
          </div>

          <h2 style={{ fontSize: "1.35rem", margin: "0 0 6px 0", color: "var(--text)" }}>
            PaceReach Free Beta Launch
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.92rem", maxWidth: "600px" }}>
            Get 6 months of complimentary Lite access with Gmail API sending, recipient safety checks, and automated follow-ups.
          </p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "6px", alignItems: "flex-end" }}>
          {hasFreeBeta ? (
            <span className="pill" style={{ background: "var(--success-bg)", color: "var(--success-text)", borderColor: "var(--success-border)", padding: "8px 16px" }}>
              ✓ Active Beta Account
            </span>
          ) : userPlanId ? (
            <span className="pill" style={{ padding: "8px 16px" }}>
              Active Subscription
            </span>
          ) : (
            <button
              disabled={loading || (isFull && !hasFreeBeta)}
              onClick={handleActivate}
              className="landing-primary-cta"
            >
              {loading ? "Allocating Seat..." : isFull ? "Beta Full — Join Waitlist" : "Claim Free Beta Seat →"}
            </button>
          )}
        </div>
      </div>

      <hr style={{ border: 0, borderTop: "1px solid var(--border-subtle)", margin: "0" }} />

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "20px",
          fontSize: "0.84rem",
          color: "var(--text-secondary)",
        }}
      >
        <div>
          <strong>Duration:</strong> 6 months of Lite access
        </div>
        <div>
          <strong>Capacity:</strong> 25 public seats + 1 founder seat
        </div>
        <div>
          <strong>Sending Volume:</strong> 25-30 emails/day during Beta
        </div>
        <div>
          <strong>Connection:</strong> Direct Gmail OAuth API
        </div>
      </div>

      {error && (
        <div className="error" role="alert" style={{ margin: 0 }}>
          {error}
        </div>
      )}

      {success && (
        <div className="success" role="alert" style={{ margin: 0 }}>
          {success}
        </div>
      )}
    </section>
  );
}
