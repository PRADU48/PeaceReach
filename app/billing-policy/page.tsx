import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { LEGAL_BRAND_NAME, LEGAL_LAST_UPDATED, LEGAL_SUPPORT_EMAIL } from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Billing Policy",
  description:
    "Billing and Refund Policy for PaceReach. Information about fixed-term access purchases, expirations, refunds, and billing disputes.",
  path: "/billing-policy",
  keywords: ["billing policy", "refund policy", "fixed-term access", "payment terms"]
});

export default function BillingPolicyPage() {
  return (
    <>
      <PublicNav />
      <LegalPage
        title="Billing & Refund Policy"
        subtitle="How fixed-term access purchases, refunds, and billing issues are handled."
        lastUpdated={LEGAL_LAST_UPDATED}
        introduction={`This policy explains how ${LEGAL_BRAND_NAME} billing works. PaceReach offers subscription access for fixed monthly or yearly terms (Lite and Starter). If you participate in our temporary free beta, access is free under specific seat limits.`}
        sections={[
          {
            heading: "Fixed-term access plans",
            bullets: [
              "Lite: $9/month, supports 1 connected Gmail inbox, 50 emails/day cap, 1 active campaign, sequencing, and follow-ups.",
              "Starter: $19/month, supports 2 connected Gmail inboxes, 250 emails/day cap, unlimited campaigns, sequencing, follow-ups, and warmup.",
              "Access remains active until the purchased term ends. Plans do not auto-renew unless specified at checkout."
            ]
          },
          {
            heading: "Free beta program",
            bullets: [
              "We may offer temporary Free Beta seats. Free Beta grants access to the Lite plan only.",
              "Daily sending during Free Beta may be capped lower (e.g. 25 emails/day) at our discretion.",
              "The Starter plan includes enhanced capacity (2 inboxes, advanced sequences, team workspace) and is available upon subscription activation."
            ]
          },
          {
            heading: "Pricing, currency, and taxes",
            bullets: [
              "Prices are shown in the currency displayed at checkout, which may vary by plan, promotion, or payment provider (e.g. Razorpay).",
              "Listed prices do not include local taxes, duties, or bank transaction charges, which are the sender's responsibility.",
              "Future price changes apply prospectively and do not retroactively alter an already-purchased term."
            ]
          },
          {
            heading: "Checkout and payment processing",
            bullets: [
              "Payments are processed through standard integration checkouts (such as Razorpay).",
              "We do not store your credit card details; all transaction operations are handled securely by the payment processor."
            ]
          },
          {
            heading: "Refunds and cancellations",
            paragraphs: [
              "Paid terms are generally non-refundable once access has been provisioned. We do not provide prorated credits for partial use or early cancellations."
            ],
            bullets: [
              "Refunds or corrections are issued for verified duplicate charges or payment processing errors.",
              "Refunds are not granted for campaign outcomes, inbox placement rates, or account suspensions resulting from violations of our Acceptable Use Policy."
            ]
          },
          {
            heading: "Disputes and support",
            paragraphs: [
              `If you believe a charge was unauthorized or incorrect, contact ${LEGAL_SUPPORT_EMAIL} immediately with the transaction details. If a payment is reversed, disputed, or charged back, access to the corresponding paid workspace may be restricted.`
            ]
          }
        ]}
      />
    </>
  );
}
// Note: Legal review recommended before launch.
