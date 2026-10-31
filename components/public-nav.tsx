"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";

export function PublicNav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile drawer on ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  // Lock body scroll when mobile menu is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const isActive = (href: string) => {
    if (!pathname) return false;
    if (href === "/") {
      return pathname === "/";
    }
    return pathname.startsWith(href);
  };

  return (
    <header className="site-header-nav" role="banner" aria-label="Public navigation">
      <div className="nav-inner-container">
        {/* Brand Block */}
        <div className="nav-brand-wrap">
          <Link href="/" className="nav-brand-link" onClick={() => setMobileOpen(false)}>
            <span className="nav-brand-symbol" aria-hidden="true">
              P
            </span>
            <span className="nav-brand-name">PaceReach</span>
          </Link>
        </div>

        {/* Desktop Links */}
        <nav className="nav-menu-desktop" aria-label="Primary navigation">
          <Link href="/#how-it-works" className="nav-item-link">
            How It Works
          </Link>
          <Link href="/#architecture" className="nav-item-link">
            Architecture
          </Link>
          <Link href="/#capabilities" className="nav-item-link">
            Capabilities
          </Link>
          <Link href="/pricing" className={`nav-item-link ${isActive("/pricing") ? "is-active" : ""}`}>
            Pricing
          </Link>
          <Link href="/#faq" className="nav-item-link">
            FAQ
          </Link>
          <Link href="/contact" className={`nav-item-link ${isActive("/contact") ? "is-active" : ""}`}>
            Contact
          </Link>
        </nav>

        {/* Action Buttons */}
        <div className="nav-actions-desktop">
          <Link href="/login" className="nav-login-btn">
            Log in
          </Link>
          <Link href="/signup" className="nav-primary-cta">
            Get Started →
          </Link>
        </div>

        {/* Mobile Hamburger Toggle */}
        <button
          type="button"
          className="nav-mobile-btn"
          aria-expanded={mobileOpen}
          aria-controls="mobile-navigation-drawer"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {mobileOpen ? (
              <>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </>
            ) : (
              <>
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </>
            )}
          </svg>
        </button>
      </div>

      {/* Mobile Backdrop & Drawer */}
      {mobileOpen && (
        <div
          id="mobile-navigation-drawer"
          className="nav-mobile-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
        >
          <div className="nav-mobile-pane">
            <nav className="nav-mobile-links" aria-label="Mobile Navigation Links">
              <Link
                href="/#how-it-works"
                className="nav-mobile-link"
                onClick={() => setMobileOpen(false)}
              >
                How It Works
              </Link>
              <Link
                href="/#architecture"
                className="nav-mobile-link"
                onClick={() => setMobileOpen(false)}
              >
                Architecture
              </Link>
              <Link
                href="/#capabilities"
                className="nav-mobile-link"
                onClick={() => setMobileOpen(false)}
              >
                Capabilities
              </Link>
              <Link
                href="/pricing"
                className={`nav-mobile-link ${isActive("/pricing") ? "is-active" : ""}`}
                onClick={() => setMobileOpen(false)}
              >
                Pricing
              </Link>
              <Link
                href="/#faq"
                className="nav-mobile-link"
                onClick={() => setMobileOpen(false)}
              >
                FAQ
              </Link>
              <Link
                href="/contact"
                className={`nav-mobile-link ${isActive("/contact") ? "is-active" : ""}`}
                onClick={() => setMobileOpen(false)}
              >
                Contact
              </Link>
            </nav>

            <div className="nav-mobile-actions">
              <Link
                href="/login"
                className="nav-mobile-login"
                onClick={() => setMobileOpen(false)}
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="nav-mobile-signup"
                onClick={() => setMobileOpen(false)}
              >
                Get Started →
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
