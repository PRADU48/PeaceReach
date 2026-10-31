"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getClientFingerprint } from "@/lib/client-fingerprint";

function parseApiErrorMessage(data: unknown, fallback: string, thrownError?: unknown) {
  let message = fallback;
  let requestId: string | null = null;

  if (data && typeof data === "object") {
    const payload = data as Record<string, unknown>;
    const payloadError = payload.error;

    if (payloadError && typeof payloadError === "object") {
      const errorObject = payloadError as Record<string, unknown>;
      if (typeof errorObject.message === "string" && errorObject.message.trim()) {
        message = errorObject.message;
      }
      if (typeof errorObject.requestId === "string" && errorObject.requestId.trim()) {
        requestId = errorObject.requestId;
      }
    } else if (typeof payloadError === "string" && payloadError.trim()) {
      message = payloadError;
    }

    if (message === fallback && typeof payload.message === "string" && payload.message.trim()) {
      message = payload.message;
    }

    if (!requestId && typeof payload.requestId === "string" && payload.requestId.trim()) {
      requestId = payload.requestId;
    }
  }

  if (message === fallback && thrownError instanceof Error && thrownError.message.trim()) {
    message = thrownError.message;
  }

  return requestId ? `${message} (Request ID: ${requestId})` : message;
}

export function LaunchButton({
  campaignId,
  disabled
}: {
  campaignId: string;
  disabled?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  return (
    <div className="form-grid" style={{ gap: 6 }}>
      <button
        type="button"
        className="ghost-button"
        disabled={disabled || loading}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            const response = await fetch("/api/campaigns/launch", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-pacereach-fingerprint": getClientFingerprint()
              },
              body: JSON.stringify({ campaignId })
            });
            let payload: unknown = null;
            try {
              payload = await response.json();
            } catch {
              payload = null;
            }
            setLoading(false);

            if (!response.ok) {
              setError(parseApiErrorMessage(payload, "Failed to launch campaign"));
              return;
            }

            router.refresh();
          } catch (error) {
            setLoading(false);
            setError(parseApiErrorMessage(null, "Failed to launch campaign", error));
          }
        }}
      >
        {loading ? "Launching..." : "Launch"}
      </button>
      {error && <span className="error">{error}</span>}
    </div>
  );
}
