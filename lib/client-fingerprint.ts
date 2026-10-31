"use client";

const STORAGE_KEY = "pacereach_client_fingerprint_v1";

export function getClientFingerprint() {
  if (typeof window === "undefined") {
    return "server";
  }

  const existing = window.localStorage.getItem(STORAGE_KEY);
  if (existing) {
    return existing;
  }

  const value =
    typeof window.crypto?.randomUUID === "function"
      ? window.crypto.randomUUID()
      : `fp_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

  window.localStorage.setItem(STORAGE_KEY, value);
  return value;
}
