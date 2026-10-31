import Link from "next/link";
import { LEGAL_SUPPORT_EMAIL } from "@/lib/legal";

export type LegalSection = {
  heading: string;
  paragraphs?: string[] | undefined;
  bullets?: string[] | undefined;
};

type LegalPageProps = {
  title: string;
  subtitle: string;
  lastUpdated: string;
  introduction: string;
  sections: LegalSection[];
};

export function LegalPage({ title, subtitle, lastUpdated, introduction, sections }: LegalPageProps) {
  return (
    <main className="app-shell" style={{ maxWidth: "860px", paddingTop: "16px" }}>
      {/* Document Header */}
      <header style={{ marginBottom: "36px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
          <span className="pill pill-burgundy">Legal & Governance</span>
          <span className="muted" style={{ fontSize: "0.82rem" }}>
            Last updated: {lastUpdated}
          </span>
        </div>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.6rem)", marginBottom: "10px" }}>{title}</h1>
        <p className="muted" style={{ fontSize: "1.05rem", lineHeight: 1.6, color: "var(--text-secondary)" }}>
          {subtitle}
        </p>
        <p style={{ marginTop: "14px", fontSize: "0.95rem", lineHeight: 1.65 }}>{introduction}</p>
      </header>

      {/* Editorial Document Body: Continuous and readable */}
      <article
        className="card"
        style={{
          padding: "clamp(24px, 4vw, 44px)",
          display: "grid",
          gap: "32px",
          boxShadow: "var(--shadow-sm)"
        }}
      >
        {sections.map((section, index) => (
          <section key={section.heading} style={{ borderTop: index > 0 ? "1px solid var(--border-subtle)" : "none", paddingTop: index > 0 ? "24px" : "0" }}>
            <h2 style={{ fontSize: "1.25rem", marginBottom: "12px", color: "var(--text)" }}>
              {index + 1}. {section.heading}
            </h2>
            {section.paragraphs?.map((paragraph, pIdx) => (
              <p key={pIdx} style={{ fontSize: "0.92rem", lineHeight: 1.7, marginBottom: "10px" }}>
                {paragraph}
              </p>
            ))}
            {section.bullets && (
              <ul style={{ marginTop: "10px", display: "grid", gap: "8px", paddingLeft: "20px" }}>
                {section.bullets.map((bullet, bIdx) => (
                  <li key={bIdx} style={{ fontSize: "0.9rem", lineHeight: 1.6 }}>
                    {bullet}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}

        {/* Contact & Support Section */}
        <section style={{ borderTop: "1px solid var(--border)", paddingTop: "24px", marginTop: "12px" }}>
          <h2 style={{ fontSize: "1.15rem", marginBottom: "8px" }}>Questions or Concerns?</h2>
          <p className="muted" style={{ fontSize: "0.9rem", marginBottom: "14px" }}>
            If you have questions regarding our legal terms or privacy protocols, reach out directly to our compliance team at{" "}
            <a href={`mailto:${LEGAL_SUPPORT_EMAIL}`} style={{ fontWeight: 600 }}>
              {LEGAL_SUPPORT_EMAIL}
            </a>
            .
          </p>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <Link href="/contact" className="ghost-button" style={{ fontSize: "0.85rem", padding: "6px 14px" }}>
              Contact Support
            </Link>
            <Link href="/" className="ghost-button" style={{ fontSize: "0.85rem", padding: "6px 14px" }}>
              Return to Home
            </Link>
          </div>
        </section>
      </article>
    </main>
  );
}
