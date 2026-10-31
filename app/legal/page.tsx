import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { LegalAcceptanceForm } from "@/components/legal-acceptance-form";
import { createPageMetadata } from "@/lib/metadata";
import { requirePageUser } from "@/lib/page-auth";
import { hasAcceptedRequiredLegal, LEGAL_ACCEPTANCE_VERSION } from "@/lib/legal";



export const metadata: Metadata = createPageMetadata({
  title: "Legal Acceptance",
  description: "Review and accept the latest PaceReach Terms of Service and Privacy Policy before continuing.",
  path: "/legal",
  noIndex: true
});

export default async function LegalAcceptancePage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser();
  const resolvedSearchParams = (await searchParams) ?? {};
  const nextValue = resolvedSearchParams.next;
  const nextPath = typeof nextValue === "string" && nextValue.startsWith("/") ? nextValue : "/dashboard";

  if (hasAcceptedRequiredLegal(user)) {
    redirect(nextPath);
  }

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} showNavLinks={false} />

      <section className="auth-card legal-acceptance-card">
        <p className="landing-kicker">Required before continuing</p>
        <h1>Review and accept the latest legal terms</h1>
        <p className="muted" style={{ marginTop: 10 }}>
          PaceReach requires acceptance of the Terms of Service and Privacy Policy before account access, dashboard
          access, or paid feature access. Current version: <strong>{LEGAL_ACCEPTANCE_VERSION}</strong>.
        </p>
        <LegalAcceptanceForm nextPath={nextPath} />
      </section>
    </main>
  );
}
