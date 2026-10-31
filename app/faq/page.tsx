import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { createPageMetadata } from "@/lib/metadata";
import { headers } from "next/headers";
import Link from "next/link";

export const metadata: Metadata = createPageMetadata({
  title: "Frequently Asked Questions",
  description:
    "Frequently asked questions about the PaceReach cold outreach platform. Learn about features, pricing, inbox connection, campaign performance, and more.",
  path: "/faq",
  keywords: [
    "FAQ",
    "cold outreach questions",
    "email campaign help",
    "PaceReach support",
    "Gmail connection guide"
  ]
});

export default async function FAQPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const faqs = [
    {
      question: "What is PaceReach?",
      answer:
        "PaceReach is a high-trust cold outreach platform that helps solo operators, founders, and sales teams launch, track, and manage personalized Gmail-based campaigns with pre-flight safety checks and automated follow-up sequences."
    },
    {
      question: "How does PaceReach pricing work?",
      answer:
        "PaceReach offers straightforward subscription tiers. The Lite plan ($9/mo or $90/yr) supports 1 connected Google Workspace inbox, 50 daily sends, and 1 active campaign. The Starter plan ($19/mo or $190/yr) unlocks 2 connected inboxes with automated rotation, 250 daily sends, automated 4-stage mailbox warmup, unlimited campaigns, and A/B testing."
    },
    {
      question: "How do I connect my Gmail account?",
      answer:
        "Connecting Gmail is seamless and secure. In your dashboard under Inbox Settings, click 'Connect Google Account' to authenticate via official Google OAuth 2.0. We never ask for or store your personal account passwords."
    },
    {
      question: "How do you protect my domain reputation and prevent spam?",
      answer:
        "We utilize randomized sending intervals, verify recipient formatting and MX records, and run pre-flight content analysis to alert you if your subject line or message body contains common spam triggers."
    },
    {
      question: "How does follow-up automation work?",
      answer:
        "You can schedule multi-touch sequence delays (e.g. 2, 4, or 7 days). PaceReach automatically halts follow-ups when a prospect responds to your initial email."
    }
  ];

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer
      }
    }))
  };

  return (
    <>
      <PublicNav />
      <main className="app-shell" style={{ paddingTop: 12 }}>
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />

        {/* Header */}
        <header style={{ textAlign: "center", maxWidth: "680px", margin: "16px auto 36px auto" }}>
          <span className="pill pill-burgundy" style={{ marginBottom: 12 }}>
            Help & Knowledgebase
          </span>
          <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", marginBottom: 12 }}>
            Frequently Asked Questions
          </h1>
          <p className="muted" style={{ fontSize: "1.05rem", lineHeight: 1.6 }}>
            Everything you need to know about our cold outreach engine, Google OAuth connection, and deliverability protection.
          </p>
        </header>

        {/* FAQ Accordion List */}
        <section style={{ maxWidth: "800px", margin: "0 auto", display: "grid", gap: "16px" }}>
          {faqs.map((faq, index) => (
            <article key={index} className="card" style={{ padding: "24px 28px" }}>
              <h2 style={{ fontSize: "1.1rem", marginBottom: 10, color: "var(--text)" }}>
                {faq.question}
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.92rem", lineHeight: 1.65 }}>
                {faq.answer}
              </p>
            </article>
          ))}
        </section>

        {/* Support Help Card */}
        <section
          className="card"
          style={{
            maxWidth: "800px",
            margin: "36px auto 0 auto",
            padding: "28px",
            textAlign: "center",
            background: "var(--surface-secondary)"
          }}
        >
          <h2 style={{ fontSize: "1.25rem", marginBottom: 8 }}>Still have questions?</h2>
          <p className="muted" style={{ fontSize: "0.92rem", marginBottom: 18, maxWidth: "480px", margin: "0 auto 18px auto" }}>
            Can&apos;t find what you are looking for? Reach out directly to our engineering and support team.
          </p>
          <Link href="/contact" className="landing-primary-cta" style={{ padding: "10px 20px" }}>
            Contact Support →
          </Link>
        </section>
      </main>
    </>
  );
}
