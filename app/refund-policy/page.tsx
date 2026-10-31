import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_BRAND_NAME, LEGAL_LAST_UPDATED, LEGAL_SUPPORT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Refund Policy",
  description: "Refund policy for PaceReach fixed-term purchases, duplicate charges, and billing corrections.",
  path: "/refund-policy",
  keywords: ["refund policy", "billing corrections", "fixed-term purchases"]
});

export default function RefundPolicyPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Refund Policy"
        subtitle="How refunds, cancellations, and billing disputes are handled."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`${LEGAL_BRAND_NAME} sells fixed-term subscription access (Lite and Starter). If you participate in our temporary free beta, no charges apply. This page outlines the circumstances under which refunds or billing adjustments may be issued.`}
        sections={[
          {
            heading: "General policy",
            paragraphs: [
              "Paid plans (monthly and yearly fixed-term access) are non-refundable once the billing term has started and features have been provisioned to your account. We do not offer prorated refunds or credits for unused periods or early cancellation."
            ]
          },
          {
            heading: "Eligibility for refunds",
            bullets: [
              "Duplicate charges or clear billing errors caused by PaceReach or our payment processor (such as Razorpay).",
              "Technical issues that completely prevent you from sending campaigns, which are verified by our team and could not be resolved within 5 business days of reporting.",
              "Mandatory requirements under applicable consumer protection laws in your local jurisdiction."
            ]
          },
          {
            heading: "Beta exclusions",
            paragraphs: [
              "Accounts on the Free Beta program do not pay subscription fees and are therefore not eligible for any financial refunds or cash equivalents.",
              "If a plan is unavailable or disabled in your region, no advance payments are collected for it, and no pre-purchase refunds apply."
            ]
          },
          {
            heading: "How to request a refund",
            paragraphs: [
              `To submit a refund request, email ${LEGAL_SUPPORT_EMAIL} with the subject line 'Refund Request'. Please include the payment receipt, transaction ID, account email, and a brief description of the issue. We review all requests within 7 business days.`
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
