import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_BRAND_NAME, LEGAL_LAST_UPDATED, LEGAL_SUPPORT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Anti-Spam & Email Sending Policy",
  description:
    "Anti-Spam and Email Sending Policy for PaceReach. Information about spam compliance, sending rules, and mailbox requirements.",
  path: "/anti-spam",
  keywords: ["anti-spam", "email sending policy", "spam compliance", "outreach compliance"]
});

export default function AntiSpamPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Anti-Spam & Email Sending Policy"
        subtitle="Our guidelines for keeping outreach clean, high-deliverability, and compliant."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`${LEGAL_BRAND_NAME} is an outbound outreach platform. We enforce a zero-tolerance policy for spam, abusive sending, and compliance violations to protect recipient networks and maintain inbox deliverability.`}
        sections={[
          {
            heading: "What we define as spam",
            paragraphs: [
              "We define spam as unsolicited bulk email, phishing attempts, fraudulent messages, scams, or any outbound email sent without a lawful basis or consent.",
              "Even if your outreach is business-to-business (B2B), it must comply with regional communication laws and the guidelines set out below."
            ]
          },
          {
            heading: "List sourcing and verification",
            bullets: [
              "No purchased lists: You must not send emails to lists bought, rented, or leased from third parties.",
              "No bulk web scraping: You must not compile list directories using automated web scrapers where contacts have not expressed a legitimate interest.",
              "Verification required: We strongly recommend cleaning and verifying your recipient email lists before importing them into PaceReach to prevent high hard bounces."
            ]
          },
          {
            heading: "Gmail and Workspace compliance",
            paragraphs: [
              `Since PaceReach operates via the Gmail API, all sending activity is subject to Google's policies.`,
              "To protect your deliverability and maintain platform compliance, PaceReach programmatically enforces reputation safeguards:",
              "• Bounce Rate: Keep your overall bounce rate below 5%. A daily bounce rate of 5% or higher triggers automated dashboard warnings. A rate of 8% or higher will result in the automatic pausing of all campaigns to protect your domain.",
              "• Spam Complaint Rate: Recipient spam reports should be kept below 0.1% for Google Workspace health. Inside PaceReach, a complaint rate of 0.2% or higher triggers automated warnings, and a rate of 1.0% or higher results in the automatic pausing of campaigns.",
              "• Opt-out mechanisms: Every commercial email must include a clear, easy-to-use method for recipients to opt out (such as an unsubscribe link or explicit reply instructions) that you honor immediately."
            ]
          },
          {
            heading: "Prohibited content and messaging",
            bullets: [
              "Do not use misleading subject lines, fake header info, or falsified sender names.",
              "Do not promote illegal services, scams, financial fraud, pyramid schemes, or unregistered regulated goods.",
              "Do not include malware links, tracking redirects designed to bypass security filters, or phishing forms."
            ]
          },
          {
            heading: "Enforcement and warnings",
            paragraphs: [
              `If our deliverability systems detect bounce rates or spam complaints exceeding safety thresholds, or if we receive direct abuse reports at ${LEGAL_SUPPORT_EMAIL}, we will take immediate action.`,
              "This action may include warning the workspace, locking active campaigns, disabling inbox connections, or terminating the account immediately without eligibility for a refund."
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
