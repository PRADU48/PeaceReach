"use client";

import { useState } from "react";

export function LogoutButton() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <form
        action="/api/auth/logout?next=/"
        method="post"
        onSubmit={() => {
          setError(null);
          setIsPending(true);
        }}
      >
        <button
          type="submit"
          className="ghost-button"
          disabled={isPending}
        >
          {isPending ? "Logging out..." : "Logout"}
        </button>
      </form>
      {error ? <span className="muted">{error}</span> : null}
    </>
  );
}
