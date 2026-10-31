// Campaign Creation: Build and configure new outreach campaigns

import Link from "next/link";
import nextDynamic from "next/dynamic";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { getPlanById, getPlanUsageLimits } from "@/lib/plan-limits";
import { getFeatureWorkspace } from "@/lib/feature-center-store";
import { RiskStatus } from "@/components/risk-status";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";



const CampaignForm = nextDynamic(
  () => import("@/components/campaign-form").then((module) => module.CampaignForm),
  {
    loading: () => <p className="muted">Loading campaign builder...</p>
  }
);

export default async function NewCampaignPage() {
  const { user, compliance } = await requireProtectedPageUser({
    nextPath: "/campaigns/new",
    requirePlan: true
  });

  try {
    const plan = getPlanById(user.currentPlanId);
    if (!plan) {
      throw new Error("An active plan is required.");
    }
    const planLimits = getPlanUsageLimits(plan);
    const featureWorkspace = await getFeatureWorkspace(user.id);

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        <div className="page-header">
          <div>
            <span className="landing-kicker">Outreach Engine</span>
            <h1 className="page-title">Create Campaign</h1>
            <p className="page-subtitle">
              Draft high-deliverability sequences, personalize variables (<code>{"{{name}}"}</code>, <code>{"{{company}}"}</code>), and set smart follow-up intervals.
            </p>
          </div>
          <div className="page-header-actions">
            <Link href="/onboarding" className="ghost-button">
              Need guided setup? Quick Start &rarr;
            </Link>
          </div>
        </div>

        {compliance ? (
          <div className="compliance-banner" style={{ marginBottom: "1.5rem" }}>
            <RiskStatus compliance={compliance} />
            <p className="muted" style={{ marginTop: "0.5rem", fontSize: "0.875rem" }}>
              {compliance.detail}
            </p>
          </div>
        ) : null}

        <CampaignForm
          maxFollowUps={planLimits.maxFollowUps}
          abTestingEnabled={plan.capabilities.abTesting}
          experiments={featureWorkspace.experiments}
        />
      </main>
    );
  } catch (error) {
    console.error("New campaign page error:", error);
    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />
        <section className="card" style={{ padding: 24, background: "var(--card)" }}>
          <h2>Campaign Builder Unavailable</h2>
          <p>The campaign builder could not load all supporting data. Refresh after migrations finish.</p>
          <p className="muted" style={{ marginTop: 12 }}>
            Error: {error instanceof Error ? error.message : "Unknown server error"}
          </p>
        </section>
      </main>
    );
  }
}

export const metadata: Metadata = createPageMetadata({
  title: "New Campaign",
  description: "Build and validate a new outreach campaign before launch.",
  path: "/campaigns/new",
  noIndex: true
});
