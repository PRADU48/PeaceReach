import dynamic from "next/dynamic";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";

const SmtpForm = dynamic(() => import("@/components/smtp-form").then((module) => module.SmtpForm), {
  loading: () => <p className="muted" style={{ padding: "24px 0" }}>Loading inbox settings...</p>
});

export const metadata: Metadata = createPageMetadata({
  title: "Inbox Settings",
  description: "Connect and manage the Gmail and inbox accounts used to send campaigns from PaceReach.",
  path: "/inboxes",
  noIndex: true
});

export default async function SmtpPage() {
  const { user } = await requireProtectedPageUser({
    nextPath: "/inboxes",
    requirePlan: true
  });

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} />

      <header className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="pill pill-burgundy">Mailbox Configuration</span>
          </div>
          <h1 className="page-title">
            Inbox Settings &amp; Connection
          </h1>
          <p className="page-subtitle">
            Connect authorized Google Workspace accounts. Lite supports 1 connected inbox; Starter supports 2 with automatic queue rotation.
          </p>
        </div>
      </header>

      <SmtpForm />
    </main>
  );
}
