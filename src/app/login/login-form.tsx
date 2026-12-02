"use client";

import { useActionState } from "react";
import { motion } from "framer-motion";
import { LockKeyhole, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { CoinIcon } from "@/components/coin-icon";
import { loginAction, type LoginState } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, {});

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="relative w-full max-w-sm"
    >
      <div className="mb-8 flex flex-col items-center gap-3 text-center">
        <motion.div
          initial={{ rotateY: 180, scale: 0.6 }}
          animate={{ rotateY: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 120, damping: 12, delay: 0.1 }}
        >
          <CoinIcon className="size-20 drop-shadow-[0_8px_24px_rgba(245,184,61,0.35)]" />
        </motion.div>
        <h1 className="text-3xl font-extrabold tracking-tight">سکه</h1>
        <p className="text-sm text-muted-foreground">تمرکز کن، سکه جمع کن، با خیال راحت خرج کن.</p>
      </div>

      <Card className="border-border/60 bg-card/80 backdrop-blur">
        <CardContent className="pt-6">
          <form action={formAction} className="space-y-4">
            {next ? <input type="hidden" name="next" value={next} /> : null}
            <div className="space-y-2">
              <Label htmlFor="password">رمز عبور</Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  autoFocus
                  dir="ltr"
                  className="h-11 ps-9 text-left"
                  aria-invalid={state.error ? true : undefined}
                />
              </div>
            </div>
            {state.error ? (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            ) : null}
            <Button type="submit" className="h-11 w-full text-base font-bold" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              ورود
            </Button>
          </form>
        </CardContent>
      </Card>
    </motion.div>
  );
}
