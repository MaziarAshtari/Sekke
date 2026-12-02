"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

/** The Sekke coin mark: a gold coin with the letter "س". */
export function CoinIcon({ className }: { className?: string }) {
  // Unique gradient ids: several icons may render at once (one inside a hidden sidebar).
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="55%" stopColor="#f5b83d" />
          <stop offset="100%" stopColor="#c98512" />
        </linearGradient>
        <linearGradient id={`${id}-rim`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff3c4" />
          <stop offset="100%" stopColor="#a8670a" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#${id}-rim)`} />
      <circle cx="32" cy="32" r="25" fill={`url(#${id}-face)`} />
      <circle cx="32" cy="32" r="21" fill="none" stroke="#a8670a" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="2 3" />
      <text
        x="32"
        y="41"
        textAnchor="middle"
        fontSize="26"
        fontWeight="800"
        fill="#7a4a06"
        style={{ fontFamily: "'Vazirmatn Variable', sans-serif" }}
      >
        س
      </text>
    </svg>
  );
}
