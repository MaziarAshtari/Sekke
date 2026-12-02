"use client";

import { useEffect, useRef } from "react";

/**
 * Horizontal scroll area for the heatmap that starts centered on today's cell (narrow screens
 * would otherwise open at Farvardin). Uses scrollBy with a measured offset, so it works with
 * either RTL scrollLeft convention.
 */
export function HeatmapScroller({ children, label }: { children: React.ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    const today = box?.querySelector<HTMLElement>("[data-today]");
    if (!box || !today) return;
    const b = box.getBoundingClientRect();
    const t = today.getBoundingClientRect();
    box.scrollBy({ left: t.left + t.width / 2 - (b.left + b.width / 2) });
  }, []);
  return (
    <div
      ref={ref}
      className="overflow-x-auto rounded-md pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      tabIndex={0}
      aria-label={label}
    >
      {children}
    </div>
  );
}
