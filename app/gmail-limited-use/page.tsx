import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_BRAND_NAME, LEGAL_LAST_UPDATED } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Gmail API Limited Use Disclosure",
  description:
    "Gmail API Limited Use Disclosure for PaceReach. Explains how we comply with Google API Services User Data Policy.",
  path: "/gmail-limited-use",
  keywords: ["Gmail API", "Limited Use Policy", "Google API compliance", "user data policy"]
});

export default function GmailLimitedUsePage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Gmail API Limited Use Disclosure"
        subtitle="Our commitment to safeguarding your Google Workspace and Gmail data."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`${LEGAL_BRAND_NAME} connects to your Gmail account via the Gmail API to schedule and send campaign emails. We take data privacy seriously and adhere strictly to Google's data use requirements.`}
        sections={[
          {
            heading: "Google API Services User Data Policy compliance",
            paragraphs: [
              `Our application's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.`,
              "We comply with all required security and privacy guidelines to protect your connected inboxes."
            ]
          },
          {
            heading: "Data access and feature delivery",
            bullets: [
              "We request only the minimum OAuth permissions required to programmatically send email campaigns and track delivery status (such as reading message IDs or checking bounces).",
              "We access Gmail user data solely to execute the outreach and follow-up sequences you configure in your workspace.",
              "We do not retrieve or store your inbox's personal email history that is unrelated to campaigns sent via PaceReach."
            ]
          },
          {
            heading: "Data sharing and non-sale policies",
            bullets: [
              "We do not sell, rent, or trade your Gmail API tokens or data to third parties.",
              "We do not use Gmail data to serve ads, build profiles, or target marketing campaigns.",
              "Gmail data is never transferred to external platforms except to execute user-requested integrations or under strict subprocessor compliance agreements."
            ]
          },
          {
            heading: "Human access restrictions",
            paragraphs: [
              "Human access to Gmail data is strictly prohibited within PaceReach, except when:",
              "• You explicitly request technical support and provide consent to inspect error logs.",
              "• It is required for security forensics or system abuse investigations.",
              "• It is necessary to comply with applicable laws or court orders."
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
