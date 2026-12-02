"use client";

import { ThemeProvider } from "next-themes";
import { Direction } from "radix-ui";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} nonce={nonce} disableTransitionOnChange>
      <Direction.Provider dir="rtl">
        <TooltipProvider>
          {children}
          <Toaster position="top-center" dir="rtl" richColors />
        </TooltipProvider>
      </Direction.Provider>
    </ThemeProvider>
  );
}
