import React from "react";
import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import PricingCards from "@/components/pricing-cards";
import { headers } from "next/headers";
import { getSelfServePlans } from "@/lib/plan-availability";
import { createPageMetadata } from "@/lib/metadata";

import { isPaidCheckoutEnabled } from "@/lib/payment-gateway";

const SELF_SERVE_PLANS = getSelfServePlans();

export const metadata: Metadata = createPageMetadata({
  title: "Pricing Plans",
  description:
    "Simple pricing built for cold email deliverability. Send more emails safely, improve inbox placement, and scale outreach without spam issues.",
  path: "/pricing",
  keywords: ["cold email pricing", "deliverability software pricing", "outbound email plans"]
});

const faqItems = [
  {
    q: "Can I launch quickly if I am new to cold email?",
    a: "Yes. PaceReach is built for fast onboarding. You get pre-built playbooks, CSV mapping, and safety checks so you can launch in under 10 minutes."
  },
  {
    q: "Why choose Starter over Lite?",
    a: "Starter adds automated warmup, multi-inbox rotation, A/B testing, and spam-risk intelligence for teams that need higher volume and multiple mailboxes."
  },
  {
    q: "Do you help prevent spam issues?",
    a: "Every plan includes pre-flight deliverability checks. Starter adds automated warmup guidance, inbox rotation, and deeper deliverability diagnostics."
  },
  {
    q: "Can I cancel at any time?",
    a: "Yes. You can cancel your subscription at any time from your account settings. You will retain full access until the end of your billing period without extra fees."
  },
  {
    q: "Does annual billing change feature access?",
    a: "No. Feature access remains identical. The annual option provides a discounted rate and uninterrupted annual access."
  }
];

const yesNo = (value: boolean) => (value ? "Yes" : "No");

const comparisonRows = [
  { label: "Monthly price", values: SELF_SERVE_PLANS.map((plan) => `$${plan.price_monthly}`) },
  { label: "Yearly price", values: SELF_SERVE_PLANS.map((plan) => `$${plan.price_yearly}`) },
  { label: "Inboxes", values: SELF_SERVE_PLANS.map((plan) => `${plan.limits.inboxes}`) },
  { label: "Emails per day", values: SELF_SERVE_PLANS.map((plan) => plan.limits.emails_per_day.toLocaleString()) },
  {
    label: "Active campaigns",
    values: SELF_SERVE_PLANS.map((plan) => (plan.limits.active_campaigns === null ? "Unlimited" : `${plan.limits.active_campaigns}`))
  },
  { label: "Inbox warmup", values: SELF_SERVE_PLANS.map((plan) => yesNo(plan.capabilities.warmup)) },
  { label: "Inbox rotation", values: SELF_SERVE_PLANS.map((plan) => yesNo(plan.capabilities.inboxRotation)) },
  { label: "A/B testing", values: SELF_SERVE_PLANS.map((plan) => yesNo(plan.capabilities.abTesting)) }
];

export default async function PricingPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const paymentsEnabled = isPaidCheckoutEnabled();
  const isRazorpayConfigured = paymentsEnabled && !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

  return (
    <>
      <PublicNav />
      <main className="app-shell" style={{ paddingTop: 8 }}>

        {/* Pricing Header: Fluid, spacious, not inside a bordered box */}
        <div style={{ textAlign: "center", maxWidth: "680px", margin: "16px auto 36px auto" }}>
          <span className="pill pill-burgundy" style={{ marginBottom: 12 }}>
            Simple, Deliverability-First Pricing
          </span>
          <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", marginBottom: 12 }}>
            Send More Emails with Predictable Placement
          </h1>
          <p className="muted" style={{ fontSize: "1.05rem", lineHeight: 1.6 }}>
            Transparent plans designed to preserve sender reputation, prevent spam triggers, and scale revenue predictably.
          </p>
          <div className="trust-row" style={{ justifyContent: "center", marginTop: 18 }}>
            <span className="pill">Launch in under 10 minutes</span>
            <span className="pill">Spam-safety guard built-in</span>
            <span className="pill">No hidden fees</span>
          </div>
        </div>

        {/* Pricing Cards */}
        <div style={{ marginBottom: 48 }}>
          <PricingCards
            isRazorpayConfigured={isRazorpayConfigured}
            paymentsEnabled={paymentsEnabled}
            freeBetaEnabled={false}
            nonce={nonce}
          />
        </div>

        {/* Feature Comparison Table */}
        <div style={{ marginBottom: 48 }}>
          <div style={{ marginBottom: 18 }}>
            <h2 style={{ fontSize: "1.4rem", marginBottom: 6 }}>Detailed Plan Comparison</h2>
            <p className="muted" style={{ margin: 0 }}>
              Review limits, warmup features, and automation capabilities across all self-serve tiers.
            </p>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Feature Capability</th>
                  {SELF_SERVE_PLANS.map((plan) => (
                    <th key={plan.id} style={{ textAlign: "center" }}>{plan.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map((row) => (
                  <tr key={row.label}>
                    <td data-label="Feature" style={{ fontWeight: 600 }}>{row.label}</td>
                    {row.values.map((value, index) => (
                      <td key={`${row.label}-${SELF_SERVE_PLANS[index]?.id}`} data-label={SELF_SERVE_PLANS[index]?.name} style={{ textAlign: "center" }}>
                        {value === "Yes" ? (
                          <span style={{ color: "var(--success)", fontWeight: 700 }}>✓</span>
                        ) : value === "No" ? (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        ) : (
                          value
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Best Fit & FAQ Grid */}
        <div className="page-grid" style={{ marginTop: 0, gap: 24 }}>
          <article className="card">
            <h2 style={{ fontSize: "1.25rem", marginBottom: 14 }}>Selecting the Right Tier</h2>
            <div style={{ display: "grid", gap: 16 }}>
              <div>
                <p style={{ fontWeight: 700, color: "var(--text)", marginBottom: 4 }}>Lite Tier</p>
                <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
                  Ideal for solo founders, freelancers, and small consultancies that need 1 connected Gmail account and controlled daily outreach with built-in spam verification.
                </p>
              </div>
              <hr style={{ margin: 0 }} />
              <div>
                <p style={{ fontWeight: 700, color: "var(--primary)", marginBottom: 4 }}>Starter Tier</p>
                <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
                  Calibrated for growing sales teams and agencies that require multiple inboxes, automated warmup schedules, A/B subject line testing, and expanded daily send volume.
                </p>
              </div>
            </div>
          </article>

          <article className="card">
            <h2 style={{ fontSize: "1.25rem", marginBottom: 14 }}>Frequently Asked Questions</h2>
            <div style={{ display: "grid", gap: 14 }}>
              {faqItems.map((item) => (
                <div key={item.q}>
                  <p style={{ fontWeight: 650, color: "var(--text)", marginBottom: 4, fontSize: "0.95rem" }}>
                    {item.q}
                  </p>
                  <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                    {item.a}
                  </p>
                </div>
              ))}
            </div>
          </article>
        </div>
      </main>
    </>
  );
}
