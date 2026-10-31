"use client";

import { useEffect, useState } from "react";

function formatSeconds(totalSeconds: number) {
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export function LiveRuntime({
  startedAt,
  stopAt,
  targetAt,
  completed = false
}: {
  startedAt?: string | Date | null;
  stopAt?: string | Date | null;
  targetAt?: string | Date | null;
  completed?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const startedMs = startedAt ? new Date(startedAt).getTime() : null;
  const stopMs = stopAt ? new Date(stopAt).getTime() : null;
  const targetMs = targetAt ? new Date(targetAt).getTime() : null;

  if (!mounted || now === null) {
    if (startedMs && !Number.isNaN(startedMs) && stopMs && !Number.isNaN(stopMs)) {
      const elapsed = Math.max(0, Math.floor((stopMs - startedMs) / 1000));
      return <span suppressHydrationWarning>{formatSeconds(elapsed)}</span>;
    }
    return <span suppressHydrationWarning>0s</span>;
  }

  if (startedMs && !Number.isNaN(startedMs)) {
    const endMs = stopMs && !Number.isNaN(stopMs) ? stopMs : now;
    const elapsed = Math.max(0, Math.floor((endMs - startedMs) / 1000));
    return <span suppressHydrationWarning>{formatSeconds(elapsed)}</span>;
  }

  if (targetMs && !Number.isNaN(targetMs)) {
    const deltaSeconds = Math.floor((targetMs - now) / 1000);

    if (completed || deltaSeconds <= 0) {
      return <span suppressHydrationWarning>0s</span>;
    }

    return <span suppressHydrationWarning>in {formatSeconds(deltaSeconds)}</span>;
  }

  return <span suppressHydrationWarning>0s</span>;
}
