import Link from "next/link";
import dynamic from "next/dynamic";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import PricingCards from "@/components/pricing-cards";
import { headers } from "next/headers";
import { getPlanById, getPlanUsageLimits, hasAccessibleSubscription } from "@/lib/plan-limits";
import { getFeatureWorkspace } from "@/lib/feature-center-store";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";
import { OnboardingChecklist } from "@/components/onboarding-checklist";
import { getOnboardingProgress } from "@/lib/onboarding-progress";

const CampaignForm = dynamic(
  () => import("@/components/campaign-form").then((module) => module.CampaignForm),
  {
    loading: () => <p className="muted">Loading campaign wizard...</p>
  }
);

const sendingTips = [
  "Start with low volume (15-20 sends) during your first 3-5 days.",
  "Keep subject lines under 6 words with conversational tone.",
  "Avoid tracking links and heavy HTML in your initial emails.",
  "Leverage personalized tags like {{name}} and {{company}}.",
  "Gradually ramp volume only when bounce rate remains below 2%."
];

export const metadata: Metadata = createPageMetadata({
  title: "Onboarding",
  description: "Activate your workspace, connect your Gmail account, and launch your first PaceReach campaign.",
  path: "/onboarding",
  noIndex: true
});

export default async function OnboardingPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const { user } = await requireProtectedPageUser({
    nextPath: "/onboarding"
  });

  const isSubscribed = await hasAccessibleSubscription(
    user.currentPlanId,
    user.subscriptionStatus,
    user.subscriptionExpiresAt,
    user.id
  );
  const plan = isSubscribed ? getPlanById(user.currentPlanId) : null;
  const planLimits = plan ? getPlanUsageLimits(plan) : null;
  let featureWorkspace = null;
  if (isSubscribed) {
    try {
      featureWorkspace = await getFeatureWorkspace(user.id);
    } catch (error) {
      console.error("Onboarding feature workspace error:", error);
    }
  }

  const onboardingProgress = await getOnboardingProgress(user);

  if (!isSubscribed) {
    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} showNavLinks={false} />

        <header style={{ textAlign: "center", maxWidth: "680px", margin: "16px auto 32px auto" }}>
          <span className="pill pill-burgundy" style={{ marginBottom: 12 }}>
            Workspace Activation
          </span>
          <h1 style={{ fontSize: "clamp(1.8rem, 3vw, 2.4rem)", marginBottom: 8 }}>
            Choose Your PaceReach Plan
          </h1>
          <p className="muted" style={{ fontSize: "1rem", lineHeight: 1.6 }}>
            Select a plan to activate your sending workspace, connect your Gmail account, and begin your first outreach sequence.
          </p>
        </header>

        <PricingCards
          isRazorpayConfigured={!!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)}
          nonce={nonce}
        />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} />

      <header style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span className="pill pill-burgundy">Activation Protocol</span>
          <span className="pill">Active Plan: {plan?.name}</span>
        </div>
        <h1 style={{ fontSize: "clamp(1.8rem, 2.8vw, 2.4rem)", marginBottom: 4 }}>
          Workspace Launchpad
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Follow the checklist below to complete inbox verification and launch your first safe sequence.
        </p>
      </header>

      <OnboardingChecklist initialProgress={onboardingProgress} />

      <section className="page-grid" style={{ marginTop: 20 }}>
        <article className="card">
          <h2 style={{ fontSize: "1.2rem", marginBottom: 6 }}>Setup Protocol</h2>
          <p className="muted" style={{ marginBottom: 10 }}>
            Plan: <strong>{plan?.name}</strong>. Enforced daily send cap: <strong>{plan?.limits.emails_per_day} emails/day</strong>.
          </p>
          <p className="muted" style={{ fontSize: "0.88rem" }}>
            Validate your domain health in <Link href="/deliverability">Deliverability</Link> before scaling send volume.
          </p>
        </article>

        <article className="card">
          <h2 style={{ fontSize: "1.2rem", marginBottom: 6 }}>Deliverability Best Practices</h2>
          <p className="muted" style={{ fontSize: "0.88rem", marginBottom: 10 }}>
            Key rules to maintain high primary inbox placement:
          </p>
          <ul style={{ paddingLeft: 18, fontSize: "0.86rem" }}>
            {sendingTips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </article>
      </section>

      <section className="card" style={{ marginTop: 24, padding: "clamp(20px, 3vw, 32px)" }}>
        <div style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: "1.25rem", marginBottom: 4 }}>Launch Your First Campaign</h2>
          <p className="muted" style={{ margin: 0 }}>
            Follow the 4-step wizard below to configure recipients, copy, and timing.
          </p>
        </div>
        <CampaignForm
          quickStart
          maxFollowUps={planLimits?.maxFollowUps || 2}
          abTestingEnabled={Boolean(plan?.capabilities.abTesting)}
          experiments={featureWorkspace?.experiments || []}
        />
      </section>
    </main>
  );
}
