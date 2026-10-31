import { Suspense } from "react";
import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { createPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = createPageMetadata({
  title: "Reset Password",
  description: "Set a new password for your PaceReach account.",
  path: "/reset-password",
  noIndex: true
});

export default function ResetPasswordPage() {
  return (
    <>
      <PublicNav />
      <main className="auth-shell">
        <section className="auth-card">
          <h1>Set a new password</h1>
          <p className="muted">Choose a new password for your PaceReach account.</p>

          <Suspense fallback={<p className="muted" style={{ marginTop: 14 }}>Loading reset link…</p>}>
            <ResetPasswordForm />
          </Suspense>
        </section>
      </main>
    </>
  );
}
