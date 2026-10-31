import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_BRAND_NAME, LEGAL_LAST_UPDATED } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Cookie Policy",
  description:
    "Cookie Policy for PaceReach. Explains cookies, local storage, and similar technologies used for authentication, reliability, and analytics.",
  path: "/cookie-policy",
  keywords: ["cookie policy", "tracking technologies", "authentication cookies", "analytics"]
});

export default function CookiePolicyPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Cookie Policy"
        subtitle="How PaceReach uses cookies, local storage, and similar technologies."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`${LEGAL_BRAND_NAME} uses cookies and similar technologies to run account sessions, keep the app stable, and understand basic product usage. This page explains the main categories of technologies we use and the choices you may have.`}
        sections={[
          {
            heading: "What we use",
            bullets: [
              "Essential authentication cookies to sign users in, maintain secure sessions, and support logout or session reset flows.",
              "Local storage or similar browser storage to preserve temporary product state, reduce stale-session errors, and support usability features.",
              "Server-side or privacy-oriented analytics and diagnostic events to understand traffic, performance, errors, and feature usage."
            ]
          },
          {
            heading: "Why we use them",
            bullets: [
              "Authenticate users and prevent unauthorized access.",
              "Keep the product reliable across page loads, browser restarts, and security events.",
              "Measure service health, troubleshoot bugs, and improve product performance.",
              "Prevent abuse, fraud, suspicious sign-in behavior, and operational misuse."
            ]
          },
          {
            heading: "What we do not use this page to promise",
            paragraphs: [
              "This policy does not promise that every browser, device, or region will receive identical storage behavior. Some technologies may vary by feature, environment, or third-party provider settings.",
              "If we introduce new non-essential tracking technologies that legally require a consent flow in a specific jurisdiction, we may provide additional notice or controls at that time."
            ]
          },
          {
            heading: "Your choices",
            bullets: [
              "You can manage cookies through your browser settings, but blocking essential cookies may prevent login, account security, or billing flows from working correctly.",
              "You can clear local storage and site data from your browser settings, though doing so may sign you out or reset product preferences.",
              "For more information about personal-data handling, see the Privacy Policy."
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
