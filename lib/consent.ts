import { COOKIE_CONSENT_VERSION } from "@/lib/legal";

export const CONSENT_STORAGE_KEY = "pacereach.cookie-consent";
export const CONSENT_COOKIE_NAME = "pacereach_cookie_consent";

export type ConsentMode = "all" | "essential";

export type ConsentState = {
  version: string;
  mode: ConsentMode;
  essential: true;
  analytics: boolean;
  decidedAt: string;
};

export function createConsentState(mode: ConsentMode, decidedAt = new Date()): ConsentState {
  return {
    version: COOKIE_CONSENT_VERSION,
    mode,
    essential: true,
    analytics: mode === "all",
    decidedAt: decidedAt.toISOString()
  };
}

export function isConsentStateCurrent(value: unknown): value is ConsentState {
  if (!value || typeof value !== "object") {
    return false;
  }

  const state = value as Partial<ConsentState>;

  return (
    state.version === COOKIE_CONSENT_VERSION &&
    state.essential === true &&
    typeof state.analytics === "boolean" &&
    (state.mode === "all" || state.mode === "essential") &&
    typeof state.decidedAt === "string"
  );
}

export function readConsentState(storage: Pick<Storage, "getItem"> | null | undefined) {
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as unknown;
    return isConsentStateCurrent(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function persistConsentState(
  storage: Pick<Storage, "setItem"> | null | undefined,
  state: ConsentState
) {
  if (storage) {
    storage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(state));
  }

  if (typeof document !== "undefined") {
    document.cookie = `${CONSENT_COOKIE_NAME}=${encodeURIComponent(JSON.stringify(state))}; path=/; max-age=31536000; samesite=lax`;
  }
}

export function clearPersistedConsent(storage: Pick<Storage, "removeItem"> | null | undefined) {
  storage?.removeItem(CONSENT_STORAGE_KEY);

  if (typeof document !== "undefined") {
    document.cookie = `${CONSENT_COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
  }
}

export function canUseAnalytics(consent: ConsentState | null) {
  return Boolean(consent?.analytics);
}
