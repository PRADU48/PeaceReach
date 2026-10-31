import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import {
  LEGAL_BRAND_NAME,
  LEGAL_BUSINESS_TYPE,
  LEGAL_ENTITY_DESCRIPTION,
  LEGAL_LAST_UPDATED,
  LEGAL_NOTICE_ADDRESS,
  LEGAL_OPERATOR_NAME,
  LEGAL_SUPPORT_EMAIL
} from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Privacy Policy",
  description:
    "Privacy Policy for PaceReach cold outreach platform. We explain how we collect, use, and protect your campaign data, Gmail OAuth data, connected-inbox data, and usage information.",
  path: "/privacy",
  keywords: ["privacy policy", "data protection", "data security"]
});

export default function PrivacyPolicyPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
      title="Privacy Policy"
      subtitle="How PaceReach collects, uses, stores, shares, and protects personal data."
      lastUpdated={LEGAL_LAST_UPDATED}
      introduction={`${LEGAL_BRAND_NAME} is a software service for email outreach, campaign management, Gmail inbox connection, and account administration. This policy explains how we handle your personal data and campaign details, and how we comply with Google API requirements.`}
      sections={[
        {
          heading: "Who we are and contact info",
          paragraphs: [
            `${LEGAL_ENTITY_DESCRIPTION}`,
            `${LEGAL_OPERATOR_NAME} acts as the operator of ${LEGAL_BRAND_NAME} as a ${LEGAL_BUSINESS_TYPE}. Privacy and legal-notice contact: ${LEGAL_SUPPORT_EMAIL}. Notice address: ${LEGAL_NOTICE_ADDRESS}.`
          ]
        },
        {
          heading: "Gmail API and User Data Policy compliance",
          paragraphs: [
            "PaceReach accesses your Gmail account only through secure Google OAuth authentication. We do not store your Google account password.",
            "Our use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.",
            "Specifically, we enforce the following restrictions on Google user data:",
            "• We access, process, and transmit Gmail data (such as headers, subject lines, message bodies, and recipient addresses) only to provide, run, and support user-requested cold email campaign features.",
            "• We do not sell, rent, or lease Gmail user data to any third party.",
            "• We do not use Gmail user data to serve advertisements, or for profiling, retargeting, or cross-context behavioral marketing.",
            "• We do not allow humans to read Gmail user data unless: (a) we have your explicit consent for specific email logs during debugging; (b) it is necessary for security reasons (such as abuse prevention); (c) it is required to comply with applicable law; or (d) the data has been fully aggregated and anonymized for internal analytics."
          ]
        },
        {
          heading: "Other personal data we collect",
          bullets: [
            "Account data: Name, email address, password hash, workspace settings, and active plan details.",
            "Campaign data: Recipient lists, email templates, message sequences, delivery status, and click/open metrics.",
            "Billing data: Plan tier, subscription terms, payment status, Razorpay transaction metadata (excluding raw credit card details).",
            "Technical logs: IP address, user-agent, session states, and diagnostic records to keep the platform secure."
          ]
        },
        {
          heading: "How we share personal data",
          bullets: [
            "We share data with infrastructure subprocessors (hosting, databases, transactional email tools) only to run the service.",
            "We share billing metadata with our payment processor (Razorpay) to verify and manage paid access.",
            "We do not sell personal data, and we do not participate in third-party tracking networks for advertising."
          ]
        },
        {
          heading: "Data retention and deletion",
          paragraphs: [
            "We retain your account and campaign data for as long as your account remains active or as needed to provide you the service.",
            "If you request account deletion by emailing us at support, we will delete or anonymize your campaign histories, connected inbox credentials, and contact data within 30 days, subject to standard backup cycles and legally mandated record-keeping obligations (such as tax invoices)."
          ]
        },
        {
          heading: "Data security and subprocessors",
          paragraphs: [
            "We use industry-standard administrative, physical, and technical safeguards. All data is encrypted in transit using SSL/TLS, and OAuth credentials and tokens are encrypted at rest.",
            "A full list of our current third-party vendors is available in our Subprocessors page."
          ]
        },
        {
          heading: "Cookies and analytics",
          paragraphs: [
            "We use essential cookies and browser local storage for user authentication, security, and remembering workspace settings. We do not use third-party advertising cookies. More information can be found in our Cookie Policy."
          ]
        },
        {
          heading: "Your rights and regional privacy laws",
          bullets: [
            "Depending on your location, you may have rights to access, correct, export, object to processing, or delete your personal data.",
            `To exercise any privacy rights, contact us at ${LEGAL_SUPPORT_EMAIL}. We will respond within the timeframe required by your local jurisdiction.`,
            `If you are targeting recipients in the EU, EEA, UK, or other regions with active privacy laws, you are the Data Controller of that recipient data, and PaceReach is the Data Processor. You are responsible for ensuring a valid lawful basis for your outreach.`
          ]
        }
      ]}
    />
    </>
  );
}
// Note: Legal review recommended before launch.
