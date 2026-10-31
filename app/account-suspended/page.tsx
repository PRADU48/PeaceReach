import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requirePageUser } from "@/lib/page-auth";
import { getComplianceOverview } from "@/lib/compliance";
import { AccountSuspended } from "@/components/account-suspended";
import { createPageMetadata } from "@/lib/metadata";



export const metadata: Metadata = createPageMetadata({
  title: "Account Suspended",
  description: "This account is temporarily suspended while compliance review is pending.",
  path: "/account-suspended",
  noIndex: true
});

export default async function AccountSuspendedPage() {
  const user = await requirePageUser();
  const compliance = await getComplianceOverview(user.id);

  if (!compliance || compliance.enforcementLevel !== "critical") {
    redirect("/dashboard");
  }

  return <AccountSuspended compliance={compliance} />;
}
