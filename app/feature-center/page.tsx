import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { FeatureCenter } from "@/components/feature-center";
import { requireProtectedPageUser } from "@/lib/page-auth";
import { getFeatureCenterData } from "@/lib/feature-center";
import { getPlanById } from "@/lib/plan-limits";
import { createPageMetadata } from "@/lib/metadata";



export const metadata: Metadata = createPageMetadata({
  title: "Feature Center",
  description: "Use plan-aware warmup guidance, experiments, automation, API, and reporting tools from one workspace.",
  path: "/feature-center",
  noIndex: true
});

export default async function FeatureCenterPage() {
  const { user } = await requireProtectedPageUser({
    nextPath: "/feature-center",
    requirePlan: true
  });

  try {
    const plan = getPlanById(user.currentPlanId);
    if (!plan) {
      throw new Error("An active plan is required.");
    }
    const data = await getFeatureCenterData(user.id, plan);

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        <div className="page-header">
          <div>
            <span className="landing-kicker">Operations Workspace</span>
            <h1 className="page-title">Feature Center</h1>
            <p className="page-subtitle">
              Plan-aware workspace for warmup guidance, multi-touch experiments, automation rules, developer API tokens, and client reporting.
            </p>
          </div>
        </div>

        <FeatureCenter plan={plan} data={data} />
      </main>
    );
  } catch (error) {
    console.error("Feature Center page error:", error);
    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />
        <section className="card" style={{ padding: 24, background: "var(--card)" }}>
          <h2>Feature Center Unavailable</h2>
          <p>The feature workspace could not be loaded right now. Refresh the page after migrations finish.</p>
          <p className="muted" style={{ marginTop: 12 }}>
            Error: {error instanceof Error ? error.message : "Unknown server error"}
          </p>
        </section>
      </main>
    );
  }
}
