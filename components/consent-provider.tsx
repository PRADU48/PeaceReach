"use client";

import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import {
  canUseAnalytics,
  clearPersistedConsent,
  createConsentState,
  persistConsentState,
  readConsentState,
  type ConsentState
} from "@/lib/consent";

type ConsentContextValue = {
  consent: ConsentState | null;
  hasHydrated: boolean;
  isBannerVisible: boolean;
  isPreferencesOpen: boolean;
  analyticsEnabled: boolean;
  acceptAll: () => void;
  acceptEssentialOnly: () => void;
  openPreferences: () => void;
  closePreferences: () => void;
  savePreferences: (analyticsEnabled: boolean) => void;
  resetConsent: () => void;
};

const ConsentContext = createContext<ConsentContextValue | null>(null);

export function ConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [hasHydrated, setHasHydrated] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);

  useEffect(() => {
    const nextConsent = readConsentState(window.localStorage);
    setConsent(nextConsent);
    setHasHydrated(true);

    if (!nextConsent) {
      clearPersistedConsent(window.localStorage);
    }
  }, []);

  function applyConsent(nextConsent: ConsentState) {
    startTransition(() => {
      setConsent(nextConsent);
      persistConsentState(window.localStorage, nextConsent);
      setIsPreferencesOpen(false);
    });
  }

  const value = useMemo<ConsentContextValue>(
    () => ({
      consent,
      hasHydrated,
      isBannerVisible: hasHydrated && consent === null,
      isPreferencesOpen,
      analyticsEnabled: canUseAnalytics(consent),
      acceptAll: () => applyConsent(createConsentState("all")),
      acceptEssentialOnly: () => applyConsent(createConsentState("essential")),
      openPreferences: () => setIsPreferencesOpen(true),
      closePreferences: () => setIsPreferencesOpen(false),
      savePreferences: (analyticsEnabled: boolean) =>
        applyConsent(createConsentState(analyticsEnabled ? "all" : "essential")),
      resetConsent: () => {
        clearPersistedConsent(window.localStorage);
        setConsent(null);
        setIsPreferencesOpen(true);
      }
    }),
    [consent, hasHydrated, isPreferencesOpen]
  );

  return <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>;
}

export function useConsent() {
  const context = useContext(ConsentContext);

  if (!context) {
    throw new Error("useConsent must be used within a ConsentProvider");
  }

  return context;
}
