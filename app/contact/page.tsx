import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { headers } from "next/headers";
import Link from "next/link";
import {
  LEGAL_BRAND_NAME,
  LEGAL_BUSINESS_TYPE,
  LEGAL_ENTITY_DESCRIPTION,
  LEGAL_NOTICE_ADDRESS,
  LEGAL_OPERATOR_NAME,
  LEGAL_SUPPORT_EMAIL
} from "@/lib/legal";

export const metadata: Metadata = createPageMetadata({
  title: "Contact Support",
  description:
    "Contact PaceReach support. Get help with cold outreach campaigns, Gmail setup, billing, or general platform inquiries.",
  path: "/contact",
  keywords: ["contact", "support", "help", "email support"]
});

export default async function ContactPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const contactSchema = {
    "@context": "https://schema.org",
    "@type": "ContactPage",
    name: "Contact PaceReach",
    description: "Get in touch with PaceReach support.",
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "Customer Support",
      availableLanguage: "en",
      email: LEGAL_SUPPORT_EMAIL
    }
  };

  return (
    <>
      <PublicNav />
      <main className="app-shell" style={{ paddingTop: 12 }}>
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(contactSchema) }}
        />

        {/* Header */}
        <header style={{ textAlign: "center", maxWidth: "680px", margin: "16px auto 36px auto" }}>
          <span className="pill pill-burgundy" style={{ marginBottom: 12 }}>
            Dedicated Support
          </span>
          <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", marginBottom: 12 }}>
            Get in Touch with PaceReach
          </h1>
          <p className="muted" style={{ fontSize: "1.05rem", lineHeight: 1.6 }}>
            Have questions about your outreach setup, deliverability checks, billing, or account verification? Our team is here to assist.
          </p>
        </header>

        {/* Contact Methods Grid */}
        <section className="page-grid" style={{ gap: 20 }}>
          <article className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: "1.5rem" }}>✉️</span>
              <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Direct Email Support</h2>
            </div>
            <p className="muted" style={{ fontSize: "0.92rem", marginBottom: 14 }}>
              For technical assistance, domain verification, and general questions:
            </p>
            <a
              href={`mailto:${LEGAL_SUPPORT_EMAIL}`}
              className="pill pill-burgundy"
              style={{ fontSize: "0.92rem", padding: "8px 14px" }}
            >
              {LEGAL_SUPPORT_EMAIL} →
            </a>
          </article>

          <article className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: "1.5rem" }}>💳</span>
              <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Billing & Accounts</h2>
            </div>
            <p className="muted" style={{ fontSize: "0.92rem", marginBottom: 14 }}>
              For subscription queries, invoice receipts, and plan adjustments:
            </p>
            <p className="muted" style={{ fontSize: "0.88rem", margin: 0 }}>
              Email us from your registered account address for expedited verification.
            </p>
          </article>

          <article className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: "1.5rem" }}>📚</span>
              <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Knowledge & FAQ</h2>
            </div>
            <p className="muted" style={{ fontSize: "0.92rem", marginBottom: 14 }}>
              Browse answers to common questions regarding Google OAuth, CSV mapping, and daily caps:
            </p>
            <Link href="/faq" className="ghost-button" style={{ fontSize: "0.88rem" }}>
              Explore FAQ Knowledgebase →
            </Link>
          </article>

          <article className="card">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span style={{ fontSize: "1.5rem" }}>🔒</span>
              <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Security & Compliance</h2>
            </div>
            <p className="muted" style={{ fontSize: "0.92rem", marginBottom: 14 }}>
              For privacy policy compliance, data deletion requests, or abuse reports:
            </p>
            <Link href="/privacy" className="ghost-button" style={{ fontSize: "0.88rem" }}>
              Review Privacy Standards →
            </Link>
          </article>
        </section>

        {/* Company Information */}
        <section className="card" style={{ marginTop: 28, padding: "28px" }}>
          <h2 style={{ fontSize: "1.2rem", marginBottom: 8 }}>Operator & Entity Details</h2>
          <p className="muted" style={{ fontSize: "0.9rem", marginBottom: 10 }}>
            <strong>{LEGAL_BRAND_NAME}</strong> is operated by {LEGAL_OPERATOR_NAME} ({LEGAL_BUSINESS_TYPE}).
          </p>
          <p className="muted" style={{ fontSize: "0.9rem", marginBottom: 10 }}>
            {LEGAL_ENTITY_DESCRIPTION}
          </p>
          <p className="muted" style={{ fontSize: "0.85rem", margin: 0 }}>
            <strong>Official Notice Address:</strong> {LEGAL_NOTICE_ADDRESS}
          </p>
        </section>
      </main>
    </>
  );
}
