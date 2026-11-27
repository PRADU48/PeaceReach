"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/system", label: "System Controls" },
  { href: "/admin/queue", label: "Queue Operations" },
  { href: "/admin/billing", label: "Billing & Subscriptions" },
  { href: "/admin/cron", label: "Cron Jobs" },
  { href: "/admin/compliance", label: "Compliance & Risk" },
  { href: "/admin/audit", label: "Audit Logs" }
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav
      className="card"
      style={{
        padding: "10px 14px",
        marginBottom: 24,
        background: "var(--surface)",
        display: "flex",
        gap: 8,
        flexWrap: "wrap"
      }}
      aria-label="Admin sections"
    >
      {NAV_ITEMS.map((item) => {
        const isActive = pathname === item.href || (pathname === "/admin" && item.href === "/admin/overview");
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={isActive ? "primary-button" : "ghost-button"}
            style={{ fontSize: "0.85rem", padding: "8px 14px", minHeight: 44 }}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
