import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { requirePageUser } from "@/lib/page-auth";
import { getGuidePlan } from "@/lib/guide-content";
import { canViewAllGuides } from "@/lib/guide-access";
import { hasAccessibleSubscription } from "@/lib/plan-limits";
import type { PlanId } from "@/lib/plans";
import { SELF_SERVE_PLAN_IDS } from "@/lib/plan-availability";



type GuidePlanPageProps = {
  params: Promise<{
    planId: string;
  }>;
};

const VALID_PLAN_IDS = new Set<PlanId>(SELF_SERVE_PLAN_IDS);

export async function generateMetadata({ params }: GuidePlanPageProps): Promise<Metadata> {
  const { planId } = await params;

  if (!VALID_PLAN_IDS.has(planId as PlanId)) {
    return {
      title: "Guide"
    };
  }

  const plan = getGuidePlan(planId as PlanId);

  return {
    title: `${plan.name} Guide`,
    description: `${plan.name} operating guide for PaceReach subscribers.`
  };
}

export default async function GuidePlanPage({ params }: GuidePlanPageProps) {
  const user = await requirePageUser();

  if (!(await hasAccessibleSubscription(user.currentPlanId, user.subscriptionStatus, user.subscriptionExpiresAt, user.id))) {
    redirect("/onboarding");
  }

  const { planId } = await params;

  if (!VALID_PLAN_IDS.has(planId as PlanId)) {
    notFound();
  }

  if (user.currentPlanId !== planId && !canViewAllGuides(user.email)) {
    redirect(`/guide/${user.currentPlanId}`);
  }

  const plan = getGuidePlan(planId as PlanId);

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} />

      <section className="card">
        <div className="guide-hero">
          <div className="guide-hero-copy">
            <Link href="/guide" className="muted">
              Back to Guide
            </Link>
            <h1 className="guide-title">{plan.guide.title}</h1>
            <p className="muted guide-summary">{plan.guide.summary}</p>
          </div>
          <div className="pill guide-plan-pill">Current plan</div>
        </div>
      </section>

      <section className="guide-metrics">
        <article className="metric">
          <p className="muted">Monthly price</p>
          <span className="value">${plan.price_monthly}</span>
        </article>
        <article className="metric">
          <p className="muted">Yearly price</p>
          <span className="value">${plan.price_yearly}</span>
        </article>
        <article className="metric">
          <p className="muted">Daily send limit</p>
          <span className="value">{plan.guideStats.dailyLimit}</span>
        </article>
        <article className="metric">
          <p className="muted">Monthly send guide</p>
          <span className="value">{plan.guideStats.monthlyLimit}</span>
        </article>
        <article className="metric">
          <p className="muted">Recipients / campaign</p>
          <span className="value">{plan.guideStats.maxRecipientsPerCampaign}</span>
        </article>
        <article className="metric">
          <p className="muted">Follow-ups</p>
          <span className="value">{plan.guideStats.maxFollowUps}</span>
        </article>
      </section>

      <section className="guide-layout">
        <div className="guide-column">
          <article className="card">
            <h2>Who this plan is for</h2>
            <ul className="quick-start-list guide-list">
              {plan.guide.whoItsFor.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>

          <article className="card">
            <h2>Best use cases</h2>
            <ul className="quick-start-list guide-list">
              {plan.guide.bestFor.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>

          <article className="card">
            <h2>How to use it well</h2>
            <ol className="quick-start-list guide-list">
              {plan.guide.howToUse.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </article>

          <article className="card">
            <h2>Daily operating model</h2>
            <ul className="quick-start-list guide-list">
              {plan.guide.dailyOperatingModel.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        </div>

        <div className="guide-column">
          <article className="card">
            <h2>Plan limits</h2>
            <ul className="quick-start-list guide-list">
              <li>{plan.limits.inboxes} inboxes included.</li>
              <li>
                {plan.limits.active_campaigns === null
                  ? "Unlimited active campaigns."
                  : `${plan.limits.active_campaigns} active campaign at a time.`}
              </li>
              <li>{plan.guideStats.dailyLimit} emails per day.</li>
              <li>{plan.guideStats.maxRecipientsPerCampaign} recipients per campaign.</li>
              <li>Recommended send delay: {plan.guideStats.sendDelay} between sends.</li>
            </ul>
          </article>

          <article className="card">
            <h2>Included features</h2>
            <ul className="quick-start-list guide-list">
              {plan.features.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
          </article>

          {plan.restrictions.length > 0 && (
            <article className="card">
              <h2>What is not included</h2>
              <ul className="quick-start-list guide-list">
                {plan.restrictions.map((restriction) => (
                  <li key={restriction}>{restriction}</li>
                ))}
              </ul>
            </article>
          )}

          <article className="card">
            <h2>Success signals</h2>
            <ul className="quick-start-list guide-list">
              {plan.guide.successSignals.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>

          <article className="card">
            <h2>When to upgrade</h2>
            <ul className="quick-start-list guide-list">
              {plan.guide.upgradeSignals.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <Link href="/payments" className="ghost-button guide-cta">
              View plans
            </Link>
          </article>
        </div>
      </section>
    </main>
  );
}
