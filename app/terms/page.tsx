import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import {
  LEGAL_BRAND_NAME,
  LEGAL_BUSINESS_TYPE,
  LEGAL_ENTITY_DESCRIPTION,
  LEGAL_JURISDICTION,
  LEGAL_LAST_UPDATED,
  LEGAL_NOTICE_ADDRESS,
  LEGAL_OPERATOR_NAME,
  LEGAL_SUPPORT_EMAIL
} from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Terms of Service",
  description:
    "Terms of Service for PaceReach outreach platform. Covers account use, campaign rules, billing, term access, and service limitations.",
  path: "/terms",
  keywords: ["terms of service", "user agreement", "acceptable use", "billing terms"]
});

export default function TermsPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
      title="Terms of Service"
      subtitle="The contract that governs access to PaceReach and use of its outreach features."
      lastUpdated={LEGAL_LAST_UPDATED}
      introduction={`By accessing or using ${LEGAL_BRAND_NAME}, you agree to these Terms of Service. These terms apply to website visitors, account holders, purchasers, administrators, and anyone using the service on behalf of a business.`}
      sections={[
        {
          heading: "Operator and service scope",
          paragraphs: [
            `${LEGAL_ENTITY_DESCRIPTION}`,
            `${LEGAL_OPERATOR_NAME} provides ${LEGAL_BRAND_NAME} as a ${LEGAL_BUSINESS_TYPE}. Business and legal notices may be sent to ${LEGAL_SUPPORT_EMAIL} with a notice address of ${LEGAL_NOTICE_ADDRESS}.`,
            `${LEGAL_BRAND_NAME} is a software service for outbound campaigns, outreach delivery via Gmail API and verified Custom SMTP, message sequencing, follow-ups, and operator controls. PaceReach does not send unsolicited campaign emails from its own shared pools; users connect their own verified accounts to send outreach.`,
            "PaceReach is not a law firm, does not provide legal advice, and does not guarantee that your campaigns comply with local or international laws."
          ]
        },
        {
          heading: "Eligibility and account responsibility",
          bullets: [
            "You must be legally able to enter into a binding agreement and, if acting for a business, have authority to bind that business.",
            "You are responsible for all activity under your account, including keeping credentials secure.",
            "You are solely responsible for the content of your campaigns, connected inboxes, recipient lists, and the messages sent through your workspace.",
            "You must ensure you have a lawful basis (or consent, where required by law) to contact every recipient in your campaigns."
          ]
        },
        {
          heading: "Outreach and spam compliance",
          bullets: [
            "You must not use PaceReach for spam, phishing, scams, fraud, illegal activity, misleading identity, harassment, malware, or abuse.",
            "You must not upload or send to purchased, scraped, or unlawfully obtained contact lists.",
            "You must comply with Google's API Services User Data Policy, Google Workspace terms, and Gmail program policies.",
            "You must provide a clear, valid sender identity and a functioning, managed method for recipients to opt out of future communications."
          ]
        },
        {
          heading: "Plans, billing, and beta terms",
          paragraphs: [
            "PaceReach offers fixed-term subscription plans (monthly or yearly) and may offer a temporary free beta program:",
            "• Lite Plan: $9/month, supports 1 connected inbox (Gmail API or Custom SMTP), 50 emails/day cap, 1 active campaign, sequence builder, and follow-ups.",
            "• Starter Plan: $19/month, supports 2 connected inboxes (Gmail API or Custom SMTP), 250 emails/day cap, unlimited campaigns, sequence builder, deliverability warmup, and feature center modules.",
            "• Free Beta: If you are participating in a temporary free beta, it is limited to select beta seats and grants Lite Plan access (which may be capped lower, for example 25 emails/day). Full Starter features require a Starter subscription.",
            "Unless specified otherwise at checkout, subscriptions do not auto-renew and access ends when the term expires. Payments may be processed via optional integrations like Razorpay. Refund terms are outlined in our Refund Policy."
          ]
        },
        {
          heading: "Customer content and data access",
          paragraphs: [
            "You retain ownership of all data, templates, and contacts you upload. You grant PaceReach a limited license to host, transmit, and process this data solely to provide and support the service.",
            "PaceReach accesses your Gmail data via the Gmail API only to transmit campaigns as requested by you. We do not sell your Gmail data, and we do not use your Gmail data for advertising or marketing purposes."
          ]
        },
        {
          heading: "Third-party services",
          paragraphs: [
            "The service relies on Google/Gmail APIs, hosting infrastructure, and payment processors. Availability is subject to the performance and terms of these third parties."
          ]
        },
        {
          heading: "Suspension and termination",
          bullets: [
            "We may suspend or terminate your access immediately if we detect high bounce rates, spam complaints, suspected abuse, payment chargebacks, or violations of our Acceptable Use Policy.",
            "Account termination does not entitle you to a refund for any prepaid term except where required by law."
          ]
        },
        {
          heading: "Disclaimers and liability limits",
          bullets: [
            "The service is provided 'as is' and 'as available' without warranties of any kind.",
            "We do not guarantee inbox placement, reply rates, or legal compliance. Compliance is the sole responsibility of the user.",
            "To the maximum extent permitted by law, PaceReach and its operator are not liable for indirect, incidental, or consequential damages, or loss of profits, data, or business opportunities.",
            "PaceReach's total aggregate liability is limited to the amount paid by you for the specific paid term giving rise to the claim."
          ]
        },
        {
          heading: "Governing law and jurisdiction",
          paragraphs: [
            `These terms are governed by the laws of ${LEGAL_JURISDICTION}. Any disputes arising from or relating to the service will be subject to the exclusive jurisdiction of the courts located in ${LEGAL_JURISDICTION}.`,
            `We may update these terms from time to time. Continued use of the service after changes take effect constitutes acceptance of the new terms.`
          ]
        }
      ]}
    />
    </>
  );
}
// Note: Legal review recommended before launch.
