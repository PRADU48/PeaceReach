export const LEGAL_BRAND_NAME = "PaceReach";
export const LEGAL_OPERATOR_NAME = process.env.LEGAL_OPERATOR_NAME || "Your Name/Company";
export const LEGAL_BUSINESS_TYPE = process.env.LEGAL_BUSINESS_TYPE || "Independent software operator and sole proprietor";
export const LEGAL_SUPPORT_EMAIL = process.env.LEGAL_SUPPORT_EMAIL || "support@example.com";
export const LEGAL_LAST_UPDATED = "June 5, 2026";
export const TERMS_OF_SERVICE_VERSION = "2026-06-05";
export const PRIVACY_POLICY_VERSION = "2026-06-05";
export const LEGAL_ACCEPTANCE_VERSION = `${TERMS_OF_SERVICE_VERSION}:${PRIVACY_POLICY_VERSION}`;
export const COOKIE_CONSENT_VERSION = "2026-06-05";
export const LEGAL_JURISDICTION = process.env.LEGAL_JURISDICTION || "State, Country";
export const LEGAL_NOTICE_ADDRESS = process.env.LEGAL_NOTICE_ADDRESS || "Address, Country";

export const LEGAL_ENTITY_DESCRIPTION =
  process.env.LEGAL_ENTITY_DESCRIPTION ||
  "PaceReach is operated by the system owner as an independent software operator and sole proprietor.";

export type LegalAcceptanceState = "accepted" | "pending";

export type LegalAcceptanceRecord = {
  legalAcceptanceState: string | null;
  legalVersion: string | null;
  termsAcceptedAt: Date | string | null;
  privacyAcceptedAt: Date | string | null;
};

export function hasAcceptedRequiredLegal(record: LegalAcceptanceRecord | null | undefined) {
  if (!record) {
    return false;
  }

  return (
    record.legalAcceptanceState === "accepted" &&
    record.legalVersion === LEGAL_ACCEPTANCE_VERSION &&
    Boolean(record.termsAcceptedAt) &&
    Boolean(record.privacyAcceptedAt)
  );
}

export function getRequiredLegalAcceptance() {
  const acceptedAt = new Date();

  return {
    legalAcceptanceState: "accepted" as const,
    legalVersion: LEGAL_ACCEPTANCE_VERSION,
    termsAcceptedAt: acceptedAt,
    privacyAcceptedAt: acceptedAt
  };
}
