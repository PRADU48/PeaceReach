import dynamic from "next/dynamic";
import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { createPageMetadata } from "@/lib/metadata";
import { requireProtectedPageUser } from "@/lib/page-auth";

const TemplateManager = dynamic(
  () => import("@/components/template-manager").then((module) => module.TemplateManager),
  {
    loading: () => <p className="muted">Loading templates...</p>
  }
);

export const metadata: Metadata = createPageMetadata({
  title: "Templates",
  description: "Manage reusable outreach templates for your PaceReach workspace.",
  path: "/templates",
  noIndex: true
});

export default async function TemplatesPage() {
  const { user } = await requireProtectedPageUser({
    nextPath: "/templates",
    requirePlan: true
  });

  return (
    <main className="app-shell">
      <AppNav email={user.email} showEmail={false} />

      <div className="page-header">
        <div>
          <span className="pill pill-burgundy" style={{ marginBottom: 8, display: "inline-block" }}>
            Playbooks &amp; Sequences
          </span>
          <h1 className="page-title">
            Outreach Templates
          </h1>
          <p className="page-subtitle">
            Create, edit, and organize custom email sequences and high-converting message templates for your workspace campaigns.
          </p>
        </div>
      </div>

      <TemplateManager />
    </main>
  );
}
