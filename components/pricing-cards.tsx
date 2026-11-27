"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { type Plan } from "@/lib/plans";
import { getSelfServePlans } from "@/lib/plan-availability";
import { formatPlanPrice } from "@/lib/plans";
import { apiClient } from "@/lib/api-client";
import { PAYMENTS_DISABLED_ERROR, getPricingCheckoutState } from "@/lib/payment-gateway";

type BillingCycle = "monthly" | "yearly";

type RazorpayCheckoutResponse = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

type RazorpayCheckoutOptions = {
  key: string;
  amount?: number;
  currency?: string;
  name: string;
  description: string;
  subscription_id: string;
  handler: (response: RazorpayCheckoutResponse) => void;
  modal?: {
    ondismiss?: () => void;
  };
};

type RazorpayInstance = {
  open: () => void;
};

type RazorpayConstructor = {
  new (options: RazorpayCheckoutOptions): RazorpayInstance;
};

type RazorpayWindow = Window & {
  Razorpay?: RazorpayConstructor;
};

function getCapabilityHighlights(plan: Plan) {
  const highlights = [
    plan.capabilities.warmup ? "Automated 4-stage warmup" : null,
    plan.capabilities.inboxRotation ? "Multi-inbox rotation" : null,
    plan.capabilities.abTesting ? "A/B subject line testing" : null,
    plan.capabilities.deliverabilityAudit ? "SPF / DKIM / DMARC diagnostics" : null,
    plan.capabilities.advancedAutomation ? "Automated follow-ups with reply detection" : null
  ].filter(Boolean);

  return highlights as string[];
}

type PricingCardsProps = {
  isRazorpayConfigured?: boolean;
  paymentsEnabled?: boolean;
  freeBetaEnabled?: boolean;
  nonce?: string | undefined;
};

const PricingCards = React.memo(function PricingCards({
  isRazorpayConfigured = true,
  paymentsEnabled = true,
  freeBetaEnabled = false,
  nonce
}: PricingCardsProps) {
  const router = useRouter();
  const [billing, setBilling] = useState<BillingCycle>("monthly");
  const [promoCode, setPromoCode] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [userPlanId, setUserPlanId] = useState<string | null>(null);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const orderedPlans = useMemo(() => {
    return [...getSelfServePlans()].sort((a, b) => a.price_monthly - b.price_monthly);
  }, []);

  useEffect(() => {
    let active = true;

    async function checkAuth() {
      try {
        const res = await apiClient<{ user?: { currentPlanId: string | null } }>("/api/me", {
          cache: "no-store",
          credentials: "include"
        });
        if (!active) return;
        setIsAuthenticated(true);
        setUserPlanId(res.user?.currentPlanId || null);
      } catch {
        if (!active) return;
        setIsAuthenticated(false);
        setUserPlanId(null);
      } finally {
        if (active) {
          setAuthChecked(true);
        }
      }
    }

    void checkAuth();

    return () => {
      active = false;
    };
  }, []);

  async function loadRazorpayScript(): Promise<void> {
    if (typeof window === "undefined") return;
    const razorpayWindow = window as RazorpayWindow;
    if (razorpayWindow.Razorpay) return;
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      if (nonce) {
        script.nonce = nonce;
      }
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Failed to load Razorpay SDK"));
      document.head.appendChild(script);
    });
  }

  function buildLoginRedirect(planId: string) {
    const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
    params.set("plan", planId);
    params.set("billing", billing);
    const pathname = typeof window === "undefined" ? "/pricing" : window.location.pathname || "/pricing";
    const next = `${pathname}?${params.toString()}`;
    return `/login?next=${encodeURIComponent(next)}`;
  }

  const handleBuy = async (planId: string) => {
    if (!paymentsEnabled) {
      setPurchaseError(PAYMENTS_DISABLED_ERROR.message);
      return;
    }
    if (!authChecked || isPurchasing) return;
    try {
      setPurchaseError(null);
      setSuccessMessage(null);
      if (!isAuthenticated) {
        router.push(buildLoginRedirect(planId));
        return;
      }

      setIsPurchasing(true);

      const trimmedPromoCode = promoCode.trim().toUpperCase();
      const data = await apiClient<{
        id?: string;
        subscription_id?: string;
        amount?: number;
        currency?: string;
        key_id?: string;
        internal_order_id?: string;
        checkout_nonce?: string;
        redirectUrl?: string;
        currentPlanId?: string;
        subscriptionStatus?: string;
        subscriptionExpiresAt?: string;
      }>("/api/payments/subscription/create", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        body: {
          planId,
          billingCycle: billing,
          promoCode: trimmedPromoCode || undefined
        }
      });

      if (data.currentPlanId) {
        setSuccessMessage("Promo code activated successfully! Redirecting you to the dashboard...");
        setUserPlanId(data.currentPlanId);
        setPromoCode("");
        router.refresh();
        setTimeout(() => {
          setIsPurchasing(false);
          if (data.redirectUrl) {
            router.push(data.redirectUrl);
          } else {
            router.push("/dashboard");
          }
        }, 1500);
        return;
      }

      if (data.redirectUrl) {
        setIsPurchasing(false);
        router.push(data.redirectUrl);
        return;
      }

      if (!data.subscription_id || !data.key_id || !data.internal_order_id || !data.checkout_nonce) {
        throw new Error("Checkout session response is incomplete");
      }

      await loadRazorpayScript();

      const options: RazorpayCheckoutOptions = {
        key: data.key_id,
        name: "PaceReach",
        description: "PaceReach Subscription",
        subscription_id: data.subscription_id,
        handler: async function (response: RazorpayCheckoutResponse) {
          try {
            const verifyJson = await apiClient<{ redirectUrl?: string }>("/api/payments/verify", {
              method: "POST",
              credentials: "include",
              cache: "no-store",
              body: {
                razorpay_subscription_id: response.razorpay_subscription_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                internal_order_id: data.internal_order_id,
                checkout_nonce: data.checkout_nonce
              }
            });
            if (verifyJson.redirectUrl) {
              router.push(verifyJson.redirectUrl);
            } else {
              router.push("/dashboard");
            }
          } catch (err: unknown) {
            const error = err instanceof Error ? err : new Error("Payment verification failed");
            console.error("Verification error", err);
            setPurchaseError("Payment verification failed: " + error.message);
          } finally {
            setIsPurchasing(false);
          }
        },
        modal: {
          ondismiss: function () {
            setIsPurchasing(false);
          }
        }
      };

      const razorpayWindow = window as RazorpayWindow;
      if (!razorpayWindow.Razorpay) throw new Error("Razorpay SDK is unavailable");
      const rzp = new razorpayWindow.Razorpay(options);
      rzp.open();
    } catch (err: unknown) {
      setIsPurchasing(false);
      const error = err instanceof Error ? err : new Error("Purchase failed");
      console.error("Purchase error", err);
      setPurchaseError(error.message || "Purchase failed");
    }
  };

  return (
    <div className="pricing-wrapper">
      {purchaseError ? (
        <div className="pricing-feedback-error" role="alert">
          <span>{purchaseError}</span>
          <button type="button" className="pricing-dismiss-btn" onClick={() => setPurchaseError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {successMessage ? (
        <div className="pricing-feedback-success" role="alert">
          <span>{successMessage}</span>
          <button type="button" className="pricing-dismiss-btn" onClick={() => setSuccessMessage(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Segmented Billing Cycle Switch */}
      <div className="pricing-toggle-wrap">
        <div className="pricing-toggle-pill" role="tablist" aria-label="Billing frequency selector">
          <button
            type="button"
            role="tab"
            aria-selected={billing === "monthly"}
            className={`pricing-toggle-btn ${billing === "monthly" ? "is-active" : ""}`}
            onClick={() => setBilling("monthly")}
          >
            Monthly Billing
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={billing === "yearly"}
            className={`pricing-toggle-btn ${billing === "yearly" ? "is-active" : ""}`}
            onClick={() => setBilling("yearly")}
          >
            Annual Billing <span className="pricing-save-chip">Save 20%</span>
          </button>
        </div>
      </div>

      {/* Pricing Grid */}
      <div className="pricing-grid-editorial">
        {orderedPlans.map((plan) => {
          const isStarter = plan.id === "starter";
          const price = formatPlanPrice(plan, billing);
          const capabilityHighlights = getCapabilityHighlights(plan);
          const checkoutState = getPricingCheckoutState({
            paymentsEnabled,
            freeBetaEnabled,
            planId: plan.id,
            userPlanId,
            isRazorpayConfigured,
            hasPromoCode: Boolean(promoCode.trim()),
            isPurchasing
          });

          return (
            <article
              key={plan.id}
              className={`pricing-card-refined ${isStarter ? "is-recommended" : ""}`}
              aria-label={`${plan.name} plan`}
            >
              {isStarter && (
                <div className="pricing-recommended-tag">
                  Recommended for Scaling
                </div>
              )}

              <div className="pricing-card-header">
                <div className="pricing-card-meta">
                  <h3 className="pricing-plan-name">{plan.name}</h3>
                  {userPlanId === plan.id && (
                    <span className="pricing-current-pill">Current Plan</span>
                  )}
                </div>

                <p className="pricing-plan-tagline">{plan.tagline}</p>

                <div className="pricing-cost-row">
                  <span className="pricing-cost-amount">{price.display}</span>
                  <span className="pricing-cost-period">
                    /{billing === "monthly" ? "month" : "month billed annually"}
                  </span>
                </div>
              </div>

              {/* Core Limits Box */}
              <div className="pricing-spec-box">
                <div className="pricing-spec-item">
                  <span className="pricing-spec-num">{plan.limits.inboxes}</span>
                  <span className="pricing-spec-label">
                    Connected Google {plan.limits.inboxes === 1 ? "Mailbox" : "Mailboxes"}
                  </span>
                </div>
                <div className="pricing-spec-item">
                  <span className="pricing-spec-num">{plan.limits.emails_per_day.toLocaleString()}</span>
                  <span className="pricing-spec-label">Safe Daily Emails</span>
                </div>
                <div className="pricing-spec-item">
                  <span className="pricing-spec-num">
                    {plan.limits.active_campaigns === null ? "Unlimited" : plan.limits.active_campaigns}
                  </span>
                  <span className="pricing-spec-label">
                    Active {plan.limits.active_campaigns === 1 ? "Campaign" : "Campaigns"}
                  </span>
                </div>
              </div>

              {/* Verified Capabilities Checklist */}
              <div className="pricing-features-section">
                <p className="pricing-features-label">Included Safeguards &amp; Features</p>
                <ul className="pricing-feature-list">
                  {capabilityHighlights.map((feature) => (
                    <li key={`${plan.id}-${feature}`} className="pricing-feature-row">
                      <svg
                        className="pricing-check-icon"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>{feature}</span>
                    </li>
                  ))}
                  {plan.features.slice(0, 4).map((feature) => (
                    <li key={`${plan.id}-feat-${feature}`} className="pricing-feature-row">
                      <svg
                        className="pricing-check-icon"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action Button */}
              <div className="pricing-card-footer">
                <button
                  type="button"
                  className={isStarter ? "pricing-btn-primary" : "pricing-btn-secondary"}
                  onClick={() => handleBuy(plan.id)}
                  disabled={!authChecked || checkoutState.disableCheckoutButton}
                >
                  {!authChecked
                    ? "Checking session..."
                    : !isAuthenticated
                    ? `Log in to select ${plan.name}`
                    : userPlanId === plan.id
                    ? "Current Active Plan"
                    : isPurchasing
                    ? "Processing..."
                    : `Get Started with ${plan.name} →`}
                </button>

                {checkoutState.statusMessage && (
                  <p className="pricing-status-note">{checkoutState.statusMessage}</p>
                )}

                {billing === "yearly" && (
                  <p className="pricing-billed-note">{price.billed}</p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
});

export default PricingCards;
