"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { BellRing, Loader2, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { currentSubscription, pushSupported, serialize, setPushFlag, subscribePush } from "@/lib/client/push";
import {
  checkPushSubscriptionAction,
  deletePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestPushAction,
} from "@/app/(app)/settings/push-actions";

type State = "checking" | "unsupported" | "denied" | "off" | "on";

/** Settings card: turn background (Web Push) notifications on or off for this device. */
export function PushSettings({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!pushSupported()) return "unsupported" as const;
      if (Notification.permission === "denied") return "denied" as const;
      const sub = await currentSubscription();
      if (!sub || !publicKey) return "off" as const;
      // The server drops subscriptions the push service reports as expired.
      const known = await checkPushSubscriptionAction(sub.endpoint);
      if (!cancelled && known) setEndpoint(sub.endpoint);
      return known ? ("on" as const) : ("off" as const);
    })()
      .then((s) => {
        if (cancelled) return;
        setPushFlag(s === "on");
        setState(s);
      })
      .catch(() => !cancelled && setState("off"));
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  function enable() {
    if (!publicKey) return;
    startTransition(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          toast.error("اجازهٔ نمایش اعلان داده نشد.");
          return;
        }
        const sub = await subscribePush(publicKey);
        const res = await savePushSubscriptionAction(serialize(sub));
        if (!res.ok) {
          await sub.unsubscribe().catch(() => undefined);
          toast.error(res.error);
          return;
        }
        setPushFlag(true);
        setEndpoint(sub.endpoint);
        setState("on");
        toast.success("اعلان‌های پس‌زمینه روشن شد.");
      } catch (err) {
        console.warn("[push] Subscribing failed", err);
        toast.error("فعال‌سازی اعلان در این مرورگر ممکن نشد.");
      }
    });
  }

  function disable() {
    startTransition(async () => {
      const sub = await currentSubscription();
      const ep = sub?.endpoint ?? endpoint;
      await sub?.unsubscribe().catch(() => undefined);
      if (ep) await deletePushSubscriptionAction(ep);
      setPushFlag(false);
      setEndpoint(null);
      setState("off");
      toast.success("اعلان‌های پس‌زمینه خاموش شد.");
    });
  }

  function test() {
    if (!endpoint) return;
    startTransition(async () => {
      const res = await sendTestPushAction(endpoint);
      if (res.ok) toast.success("اعلان آزمایشی فرستاده شد.");
      else toast.error(res.error);
    });
  }

  const disabled = pending || state === "checking" || state === "unsupported" || state === "denied" || !publicKey;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4 text-primary" aria-hidden="true" /> اعلان‌های پس‌زمینه
        </CardTitle>
        <CardDescription>
          پایان جلسه، پایان استراحت، تمام شدن سکه در تفریح و پرسش «هنوز در تفریح هستید؟» حتی وقتی برنامه باز نیست. این تنظیم برای همین
          دستگاه است و فوراً اعمال می‌شود.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!publicKey ? (
          <Alert>
            <AlertDescription>کلیدهای VAPID روی سرور تنظیم نشده‌اند؛ راهنمای README را ببینید.</AlertDescription>
          </Alert>
        ) : state === "unsupported" ? (
          <Alert>
            <AlertDescription>
              این مرورگر اعلان پس‌زمینه را پشتیبانی نمی‌کند. در آیفون ابتدا سکه را از منوی اشتراک‌گذاری به صفحهٔ اصلی اضافه کنید و از
              همان‌جا باز کنید.
            </AlertDescription>
          </Alert>
        ) : state === "denied" ? (
          <Alert variant="destructive">
            <AlertDescription>اجازهٔ اعلان برای این سایت مسدود است؛ آن را از تنظیمات مرورگر باز کنید.</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Switch
              id="push-enabled"
              checked={state === "on"}
              disabled={disabled}
              onCheckedChange={(on) => (on ? enable() : disable())}
              aria-describedby="push-status"
            />
            <Label htmlFor="push-enabled">اعلان روی این دستگاه</Label>
            <span id="push-status" className="text-xs text-muted-foreground" aria-live="polite">
              {state === "checking" ? "در حال بررسی…" : state === "on" ? "روشن" : "خاموش"}
            </span>
            {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
          </div>
          <Button variant="outline" size="sm" onClick={test} disabled={pending || state !== "on"}>
            <Send className="size-4" aria-hidden="true" />
            ارسال اعلان آزمایشی
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
