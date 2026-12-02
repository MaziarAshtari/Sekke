"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { ThemeProvider } from "next-themes";
import { Direction } from "radix-ui";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerServiceWorker } from "@/lib/client/push";

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  useEffect(() => {
    registerServiceWorker();
  }, []);
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} nonce={nonce} disableTransitionOnChange>
      {/* Animations follow the OS "reduce motion" setting. */}
      <MotionConfig reducedMotion="user">
        <Direction.Provider dir="rtl">
          <TooltipProvider>
            {children}
            <Toaster position="top-center" dir="rtl" richColors />
          </TooltipProvider>
        </Direction.Provider>
      </MotionConfig>
    </ThemeProvider>
  );
}
