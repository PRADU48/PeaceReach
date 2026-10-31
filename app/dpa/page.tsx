import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import {
  LEGAL_BRAND_NAME,
  LEGAL_LAST_UPDATED,
  LEGAL_OPERATOR_NAME
} from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Data Processing Addendum (DPA)",
  description:
    "Data Processing Addendum for PaceReach. Explains the processor and controller roles, data handling, and regulatory compliance.",
  path: "/dpa",
  keywords: ["DPA", "Data Processing Addendum", "GDPR data processing", "data processor"]
});

export default function DataProcessingAddendumPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Data Processing Addendum (DPA)"
        subtitle="Agreement governing the processing of personal data on behalf of our users."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`This Data Processing Addendum ("DPA") forms part of the Terms of Service between ${LEGAL_OPERATOR_NAME} (operating ${LEGAL_BRAND_NAME}) and you. It applies to the processing of personal data of email recipients that you upload, import, or contact through the service.`}
        sections={[
          {
            heading: "Scope and roles",
            paragraphs: [
              `When you use ${LEGAL_BRAND_NAME} to send outbound campaigns, you are the Data Controller of the contact details and content of those emails, and ${LEGAL_BRAND_NAME} acts as the Data Processor.`,
              `We process recipient personal data (such as email address, first name, last name, and custom metadata fields) solely on your instructions and to provide, support, and troubleshoot the campaign features you configure.`
            ]
          },
          {
            heading: "Processor obligations",
            bullets: [
              "Instructions: We will process personal data only in accordance with your documented instructions, including the campaign delivery settings you specify.",
              "Confidentiality: We ensure that all personnel authorized to access or process customer data are bound by strict confidentiality obligations.",
              "Security: We implement appropriate technical and organizational measures to safeguard recipient data against unauthorized access, loss, or alteration.",
              "Assistance: We will provide reasonable assistance to help you fulfill your obligations to respond to data subject requests under GDPR, CCPA, or other applicable laws."
            ]
          },
          {
            heading: "Subprocessors",
            paragraphs: [
              `You grant us general authorization to engage subprocessors to provide database storage, application hosting, and operational notifications.`,
              "Our active subprocessors are listed on our dedicated Subprocessors page. We will notify users of any changes to our subprocessors, and all subprocessors are bound by data protection obligations no less restrictive than those in this DPA."
            ]
          },
          {
            heading: "Gmail API and data separation",
            paragraphs: [
              `Because campaign sending is routed through your own connected Google accounts using the Gmail API, the delivery systems and mailbox infrastructure are managed directly by Google under your agreement with them.`,
              "PaceReach does not transfer or share your Gmail API credentials or recipient records for advertisements or profiling. All processing conforms strictly to Google's Limited Use rules."
            ]
          },
          {
            heading: "Data transfers and breaches",
            bullets: [
              "International Transfers: Where transfers of personal data cross regional borders, we apply standard contractual clauses or equivalent legal mechanisms approved by competent authorities.",
              "Breach Notification: In the event of a confirmed security incident affecting personal data processed on your behalf, we will notify you within 72 hours of verification and assist in mitigating any impact."
            ]
          },
          {
            heading: "Deletion and termination",
            paragraphs: [
              "Upon deletion of your account or termination of the service, we will delete or anonymize all recipient data and campaign histories in our production databases within 30 days, unless applicable law requires longer retention."
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
