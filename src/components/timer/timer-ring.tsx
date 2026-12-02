"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const VIEW = 300;

/** Circular progress ring; `progress` is 0..1 of the ring that is filled. */
export function TimerRing({
  progress,
  color,
  className,
  stroke = 16,
  children,
}: {
  progress: number;
  color: string;
  className?: string;
  stroke?: number;
  children?: React.ReactNode;
}) {
  const r = (VIEW - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, Math.max(0, progress));
  return (
    <div className={cn("relative aspect-square", className)}>
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="size-full -rotate-90" aria-hidden="true">
        <circle cx={VIEW / 2} cy={VIEW / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <motion.circle
          cx={VIEW / 2}
          cy={VIEW / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - p), stroke: color }}
          transition={{ duration: 0.8, ease: "linear" }}
          style={{ filter: `drop-shadow(0 0 10px color-mix(in oklch, ${color} 45%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

export const CATEGORY_COLORS = {
  WORK: "var(--cat-work)",
  BREAK: "var(--cat-break)",
  WASTE: "var(--cat-waste)",
  SLEEP: "var(--cat-sleep)",
  LEISURE: "var(--cat-leisure)",
  UNLOGGED: "var(--cat-unlogged)",
  FUTURE: "transparent",
  GRACE: "var(--coin)",
} as const;
