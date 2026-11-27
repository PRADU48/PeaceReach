import { requireAdminPageUser } from "@/lib/admin-access";
import { AdminNav } from "@/components/admin-nav";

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
      <AdminNav />

      {children}
    </main>
  );
}
