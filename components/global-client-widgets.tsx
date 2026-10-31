"use client";

import dynamic from "next/dynamic";

const ConsentBanner = dynamic(
  () => import("@/components/consent-banner").then((module) => module.ConsentBanner),
  { ssr: false }
);
const ConsentPreferencesModal = dynamic(
  () => import("@/components/consent-preferences-modal").then((module) => module.ConsentPreferencesModal),
  { ssr: false }
);
const ComplianceClient = dynamic(
  () => import("@/components/compliance-client").then((module) => module.ComplianceClient),
  { ssr: false }
);

export function GlobalClientWidgets() {
  return (
    <>
      <ConsentBanner />
      <ConsentPreferencesModal />
      <ComplianceClient />
    </>
  );
}
