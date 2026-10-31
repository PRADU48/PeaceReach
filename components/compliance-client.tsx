"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { ComplianceOverview } from "@/lib/compliance";
import { WarningToast } from "@/components/warning-toast";
import { ComplianceModal } from "@/components/compliance-modal";

type MePayload = {
  compliance?: ComplianceOverview | null | undefined;
};

export function ComplianceClient() {
  const [compliance, setCompliance] = useState<ComplianceOverview | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    async function loadCompliance() {
      const response = await fetch("/api/me", {
        cache: "no-store"
      }).catch(() => null);

      if (!response || !response.ok) {
        return;
      }

      const payload = (await response.json()) as MePayload;
      if (!cancelled) {
        setCompliance(payload.compliance || null);
      }
    }

    loadCompliance();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    if (compliance?.enforcementLevel === "critical" && pathname !== "/account-suspended") {
      router.replace("/account-suspended");
    }
  }, [compliance, pathname, router]);

  if (!compliance || compliance.enforcementLevel === "low") {
    return null;
  }

  return (
    <>
      {compliance.enforcementLevel === "medium" && !dismissed ? (
        <WarningToast compliance={compliance} onDismiss={() => setDismissed(true)} />
      ) : null}
      {(compliance.enforcementLevel === "high" || compliance.enforcementLevel === "critical") && !dismissed ? (
        <ComplianceModal compliance={compliance} onClose={() => setDismissed(true)} />
      ) : null}
    </>
  );
}
