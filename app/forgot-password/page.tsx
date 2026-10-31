import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { ForgotPasswordPageClient } from "@/components/forgot-password-page-client";
import { createPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = createPageMetadata({
  title: "Forgot Password",
  description: "Request a password reset link for your PaceReach account.",
  path: "/forgot-password",
  noIndex: true
});

export default function ForgotPasswordPage() {
  return (
    <>
      <PublicNav />
      <ForgotPasswordPageClient />
    </>
  );
}
