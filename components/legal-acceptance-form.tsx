"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { LEGAL_ACCEPTANCE_VERSION, PRIVACY_POLICY_VERSION, TERMS_OF_SERVICE_VERSION } from "@/lib/legal";

export function LegalAcceptanceForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [safeNextPath, setSafeNextPath] = useState(nextPath);

  useEffect(() => {
    if (nextPath.startsWith("/") && !nextPath.startsWith("//")) {
      setSafeNextPath(nextPath);
      return;
    }

    setSafeNextPath("/dashboard");
  }, [nextPath]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const formData = new FormData(event.currentTarget);
    const acceptedTerms = formData.get("acceptedTerms") === "on";
    const acceptedPrivacy = formData.get("acceptedPrivacy") === "on";

    const response = await fetch("/api/me/legal-acceptance", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "include",
      body: JSON.stringify({
        acceptedTerms,
        acceptedPrivacy,
        termsVersion: TERMS_OF_SERVICE_VERSION,
        privacyVersion: PRIVACY_POLICY_VERSION,
        legalVersion: LEGAL_ACCEPTANCE_VERSION
      })
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      setError(payload?.error || "Could not save your legal acceptance.");
      setLoading(false);
      return;
    }

    router.replace(safeNextPath);
    router.refresh();
  }

  return (
    <form className="form-grid" onSubmit={onSubmit} style={{ marginTop: 18 }}>
      <label className="consent-checkbox-row">
        <input name="acceptedTerms" type="checkbox" required />
        <span>
          I accept the <Link href="/terms">Terms of Service</Link>.
        </span>
      </label>

      <label className="consent-checkbox-row">
        <input name="acceptedPrivacy" type="checkbox" required />
        <span>
          I accept the <Link href="/privacy">Privacy Policy</Link>.
        </span>
      </label>

      <p className="muted">
        Version: <strong>{LEGAL_ACCEPTANCE_VERSION}</strong>. Essential cookies remain enabled for authentication,
        session handling, security, and rate limiting.
      </p>

      {error ? <div className="error">{error}</div> : null}

      <button type="submit" disabled={loading}>
        {loading ? "Saving..." : "Accept and continue"}
      </button>
    </form>
  );
}
