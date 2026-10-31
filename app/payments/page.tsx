import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import PricingCards from "@/components/pricing-cards";
import { headers } from "next/headers";
import { hasAccessibleSubscription } from "@/lib/plan-limits";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";

export const metadata: Metadata = createPageMetadata({
  title: "Billing & Subscriptions",
  description: "Review plans and manage your recurring PaceReach subscription.",
  path: "/payments",
  noIndex: true
});

export default async function PaymentPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const { user } = await requireProtectedPageUser({
    nextPath: "/payments"
  });

  const hasActiveSubscription = await hasAccessibleSubscription(
    user.currentPlanId,
    user.subscriptionStatus,
    user.subscriptionExpiresAt,
    user.id
  );

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={true} showNavLinks={hasActiveSubscription} />

      <header style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <span className="pill pill-burgundy">Account Billing</span>
          {hasActiveSubscription ? (
            <span className="pill" style={{ color: "var(--success)", borderColor: "var(--success-border)" }}>
              ● Active Subscription
            </span>
          ) : (
            <span className="pill">Plan Setup Required</span>
          )}
        </div>
        <h1 style={{ fontSize: "clamp(1.6rem, 2.4vw, 2.2rem)", marginBottom: 6 }}>
          Plans & Subscription Management
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: "0.95rem" }}>
          Manage your sending quotas, billing cycles, and active mailbox allocations.
        </p>
      </header>

      <section className="card" style={{ padding: "clamp(24px, 3vw, 36px)" }}>
        <PricingCards
          isRazorpayConfigured={!!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)}
          nonce={nonce}
        />
      </section>
    </main>
  );
}
