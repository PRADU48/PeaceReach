"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/components/logout-button";

const primaryLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/history", label: "Campaigns" },
  { href: "/inboxes", label: "Inboxes" },
  { href: "/deliverability", label: "Deliverability" },
  { href: "/templates", label: "Templates" },
  { href: "/feature-center", label: "Features" },
  { href: "/guide", label: "Guide" }
];

export function AppNav({
  email,
  showEmail = true,
  showNavLinks = true
}: {
  email: string;
  showEmail?: boolean;
  showNavLinks?: boolean;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (href: string) => {
    if (!pathname) return false;
    if (href === "/dashboard") {
      return pathname === "/dashboard";
    }
    if (href === "/history") {
      return pathname.startsWith("/history") || (pathname.startsWith("/campaigns") && !pathname.startsWith("/campaigns/new"));
    }
    return pathname.startsWith(href);
  };

  return (
    <header className="top-nav" role="banner" aria-label="App navigation">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "16px" }}>
        <div className="nav-brand-block">
          <Link href="/dashboard" className="brand-link" onClick={() => setMobileOpen(false)}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 28,
                height: 28,
                borderRadius: 8,
                background: "linear-gradient(135deg, #80142B 0%, #500A17 100%)",
                color: "#FFFFFF",
                fontSize: "0.85rem",
                fontWeight: 800,
                boxShadow: "0 2px 6px rgba(128, 20, 43, 0.25)"
              }}
            >
              P
            </span>
            <span>PaceReach</span>
          </Link>
          <span className="muted nav-tagline">cold outreach platform</span>
        </div>

        {showNavLinks && (
          <nav className="nav-links nav-links-desktop" aria-label="Primary navigation">
            {primaryLinks.map((link) => {
              const active = isActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`nav-link ${active ? "active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="nav-actions nav-links-desktop">
          <Link
            href="/campaigns/new"
            className="primary-button"
            style={{
              padding: "6px 12px",
              fontSize: "0.8rem",
              fontWeight: 650,
              whiteSpace: "nowrap",
              flexShrink: 0
            }}
          >
            + New Campaign
          </Link>
          {showEmail && email && <span className="pill nav-pill">{email}</span>}
          <LogoutButton />
        </div>

        {showNavLinks && (
          <button
            type="button"
            className="nav-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation menu"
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
                  <line x1="4" y1="8" x2="20" y2="8" />
                  <line x1="4" y1="16" x2="20" y2="16" />
                </>
              )}
            </svg>
          </button>
        )}
      </div>

      {showNavLinks && mobileOpen && (
        <div className="nav-mobile-drawer">
          <Link
            href="/campaigns/new"
            className="primary-button"
            style={{
              padding: "9px 16px",
              fontSize: "0.88rem",
              fontWeight: 650,
              textAlign: "center",
              justifyContent: "center",
              marginBottom: 4
            }}
            onClick={() => setMobileOpen(false)}
          >
            + New Campaign
          </Link>
          {primaryLinks.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`nav-link ${active ? "active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                {link.label}
              </Link>
            );
          })}
          <div className="nav-actions">
            {showEmail && email && <span className="pill nav-pill">{email}</span>}
            <LogoutButton />
          </div>
        </div>
      )}
    </header>
  );
}
