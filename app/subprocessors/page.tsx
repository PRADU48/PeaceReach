import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Subprocessors",
  description:
    "Current subprocessors and infrastructure providers used by PaceReach to run the service.",
  path: "/subprocessors",
  keywords: ["subprocessors", "infrastructure providers", "data processors", "privacy"]
});

export default function SubprocessorsPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Subprocessors"
        subtitle="Third-party providers used to host, secure, and operate PaceReach."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction="This page lists the main third-party providers that may process customer or account data when PaceReach is used in the normal course of business. The list may change as infrastructure or vendors change."
        sections={[
          {
            heading: "Application hosting and delivery",
            bullets: [
              "Application hosting provider: application hosting and content delivery network."
            ]
          },
          {
            heading: "Database and persistence",
            bullets: [
              "Database provider: managed SQL database and storage infrastructure."
            ]
          },
          {
            heading: "Payments",
            bullets: [
              "Razorpay: checkout, payment authorization, capture, refunds, disputes, and related transaction metadata."
            ]
          },
          {
            heading: "Operational email",
            bullets: [
              "Configured transactional email provider: password resets and product notices are sent through our transactional email infrastructure."
            ]
          },
          {
            heading: "Customer-controlled sending providers",
            paragraphs: [
              "Campaign delivery uses the Gmail provider that each customer connects to their own workspace. Those providers are selected and controlled by the customer rather than by PaceReach."
            ]
          },
          {
            heading: "Notes",
            bullets: [
              "Not every provider listed here will process every category of data.",
              "Questions about subprocessors or international data transfers can be sent to support using the contact details in the Privacy Policy and Contact page."
            ]
          }
        ]}
      />
    </>
  );
}
