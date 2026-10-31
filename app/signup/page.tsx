import type { Metadata } from "next";
import { PublicNav } from "@/components/public-nav";
import { SignupPageClient } from "@/components/signup-page-client";
import { createPageMetadata } from "@/lib/metadata";
import { headers } from "next/headers";

export const metadata: Metadata = createPageMetadata({
  title: "Sign Up",
  description: "Create an PaceReach account and accept the latest legal policies before starting your outreach workspace.",
  path: "/signup",
  noIndex: true
});

export default async function SignupPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      <PublicNav />
      <SignupPageClient nonce={nonce} />
    </>
  );
}
