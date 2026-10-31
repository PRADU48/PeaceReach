// Page Authentication: Server-side auth verification
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getComplianceOverview } from "@/lib/compliance";
import { hasAcceptedRequiredLegal } from "@/lib/legal";
import { hasAccessibleSubscription } from "@/lib/plan-limits";

export async function requirePageUser() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return user;
}

export async function verifyAuth() {
  return getCurrentUser();
}

type ProtectedPageOptions = {
  nextPath: string;
  requirePlan?: boolean | undefined;
  requireLegal?: boolean | undefined;
};

export async function requireProtectedPageUser({
  nextPath,
  requirePlan = false,
  requireLegal = true
}: ProtectedPageOptions) {
  const user = await requirePageUser();
  const compliance = await getComplianceOverview(user.id);

  if (compliance?.enforcementLevel === "critical") {
    redirect("/account-suspended");
  }

  if (requireLegal && !hasAcceptedRequiredLegal(user)) {
    redirect(`/legal?next=${encodeURIComponent(nextPath)}`);
  }

  if (requirePlan && !(await hasAccessibleSubscription(user.currentPlanId, user.subscriptionStatus, user.subscriptionExpiresAt, user.id))) {
    redirect("/onboarding");
  }

  return { user, compliance };
}
