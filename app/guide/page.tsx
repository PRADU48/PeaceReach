import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { getAllGuidePlans } from "@/lib/guide-content";
import { canViewAllGuides } from "@/lib/guide-access";
import { hasAccessibleSubscription } from "@/lib/plan-limits";
import { AppNav } from "@/components/app-nav";
import { getSelfServePlans } from "@/lib/plan-availability";



export const metadata: Metadata = {
  title: "Guide",
  description: "Your active PaceReach plan guide."
};

export default async function GuidePage() {
  const user = await requirePageUser();

  if (!(await hasAccessibleSubscription(user.currentPlanId, user.subscriptionStatus, user.subscriptionExpiresAt, user.id))) {
    redirect("/onboarding");
  }

  if (canViewAllGuides(user.email)) {
    const plans = getAllGuidePlans().filter((plan) => getSelfServePlans().some((entry) => entry.id === plan.id));

    return (
      <main className="app-shell">
        <AppNav email={user.email} showEmail={false} />

        <section className="card">
          <p className="pill" style={{ width: "fit-content", marginBottom: 12 }}>
            Owner preview
          </p>
          <h1 className="guide-title">All plan guides</h1>
          <p className="muted guide-summary">
            Your account can preview every guide page. Regular subscribers still only see the guide for their active
            plan.
          </p>
        </section>

        <section className="guide-preview-grid">
          {plans.map((plan) => (
            <article key={plan.id} className="card">
              <div className="guide-preview-header">
                <div>
                  <h2>{plan.name}</h2>
                  <p className="muted">{plan.tagline}</p>
                </div>
                {user.currentPlanId === plan.id && <span className="pill">Current plan</span>}
              </div>

              <p style={{ marginTop: 16 }}>{plan.guide.summary}</p>

              <div className="guide-preview-stats">
                <div className="metric">
                  <p className="muted">Price</p>
                  <span className="value">${plan.price_monthly}/mo</span>
                </div>
                <div className="metric">
                  <p className="muted">Daily limit</p>
                  <span className="value">{plan.guideStats.dailyLimit}</span>
                </div>
              </div>

              <p className="muted" style={{ marginTop: 18 }}>
                Best for: {plan.guide.whoItsFor[0]}
              </p>

              <Link href={`/guide/${plan.id}`} className="ghost-button guide-cta">
                Open {plan.name} guide
              </Link>
            </article>
          ))}
        </section>
      </main>
    );
  }

  redirect(`/guide/${user.currentPlanId}`);
}
