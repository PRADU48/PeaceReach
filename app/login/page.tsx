import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { LoginPageClient } from "@/components/login-page-client";
import { createPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = createPageMetadata({
  title: "Login",
  description: "Log in to your PaceReach account to manage campaigns, inboxes, billing, and compliance settings.",
  path: "/login",
  noIndex: true
});

export default function LoginPage() {
  return (
    <>
      <PublicNav />
      <LoginPageClient />
    </>
  );
}
