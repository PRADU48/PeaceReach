import Link from "next/link";
import { requireAdminPageUser } from "@/lib/admin-access";

const NAV_ITEMS = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/system", label: "System Controls" },
  { href: "/admin/queue", label: "Queue Operations" },
  { href: "/admin/billing", label: "Billing & Subscriptions" },
  { href: "/admin/cron", label: "Cron Jobs" },
  { href: "/admin/compliance", label: "Compliance & Risk" },
  { href: "/admin/audit", label: "Audit Logs" }
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPageUser();

  return (
    <main className="app-shell" style={{ paddingTop: 20 }}>
      {/* Admin Header */}
      <header style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <span className="pill pill-burgundy">Admin Operations</span>
          <span className="muted" style={{ fontSize: "0.85rem" }}>
            Signed in as <strong>{user.email}</strong>
          </span>
        </div>
        <h1 style={{ fontSize: "clamp(1.8rem, 2.8vw, 2.4rem)", marginBottom: 4 }}>
          PaceReach Control Console
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: "0.95rem" }}>
          Internal operations, delivery queues, manual entitlements, and compliance enforcement.
        </p>
      </header>

      {/* Admin Tab Navigation */}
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
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="ghost-button"
            style={{ fontSize: "0.85rem", padding: "6px 14px" }}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {children}
    </main>
  );
}
