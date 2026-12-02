"use client";

import { useEffect, useState } from "react";
import { toFaDigits } from "@/lib/format";

/**
 * Current time corrected by the server/client clock offset, ticking every `intervalMs`.
 * Starts at `serverNow` so server and client render the same first frame.
 */
export function useServerNow(serverNow: number, intervalMs = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const offset = serverNow - Date.now();
    const id = window.setInterval(() => setNow(Date.now() + offset), intervalMs);
    return () => window.clearInterval(id);
  }, [serverNow, intervalMs]);
  return now;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Milliseconds as mm:ss (or h:mm:ss) in Persian digits. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return toFaDigits(h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`);
}
