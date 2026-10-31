import Link from "next/link";

const productLinks = [
  { href: "/pricing", label: "Pricing & Plans" },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#architecture", label: "Architecture" },
  { href: "/#faq", label: "FAQ" },
  { href: "/contact", label: "Contact Support" }
];

const legalLinks = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/billing-policy", label: "Billing & Refund Policy" },
  { href: "/acceptable-use", label: "Acceptable Use Policy" }
];

const complianceLinks = [
  { href: "/gmail-limited-use", label: "Google API Disclosure" },
  { href: "/anti-spam", label: "Anti-Spam Policy" },
  { href: "/dpa", label: "Data Processing Addendum" },
  { href: "/cookie-policy", label: "Cookie Policy" },
  { href: "/subprocessors", label: "Subprocessors" }
];

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="editorial-site-footer" role="contentinfo" aria-label="Footer">
      <div className="footer-inner-container">
        {/* Main Columns Grid */}
        <div className="footer-main-grid">
          {/* Brand & Purpose Column */}
          <div className="footer-brand-col">
            <Link href="/" className="footer-brand-link">
              <span className="footer-brand-symbol" aria-hidden="true">
                P
              </span>
              <span className="footer-brand-title">PaceReach</span>
            </Link>
            <p className="footer-brand-desc">
              Disciplined cold outreach infrastructure for founders and sales operators who prioritize domain reputation and authentic Google Workspace mailbox dispatch.
            </p>
            <div className="footer-security-chips">
              <span className="footer-chip">Google OAuth 2.0</span>
              <span className="footer-chip">AES-256 Encrypted</span>
            </div>
          </div>

          {/* Product Links */}
          <div className="footer-nav-col">
            <p className="footer-nav-heading">Product</p>
            <ul className="footer-nav-list">
              {productLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="footer-nav-link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal Links */}
          <div className="footer-nav-col">
            <p className="footer-nav-heading">Legal</p>
            <ul className="footer-nav-list">
              {legalLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="footer-nav-link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Compliance Links */}
          <div className="footer-nav-col">
            <p className="footer-nav-heading">Compliance &amp; Trust</p>
            <ul className="footer-nav-list">
              {complianceLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="footer-nav-link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom Legal Copyright Bar */}
        <div className="footer-bottom-bar">
          <p className="footer-copyright-text">
            © {year} PaceReach. All rights reserved.
          </p>
          <p className="footer-disclaimer-text">
            Complies with the Google API Services User Data Policy, including Limited Use requirements.
          </p>
        </div>
      </div>
    </footer>
  );
}
