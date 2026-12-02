"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatNumber, toFaDigits } from "@/lib/format";
import { formatJalaliInput, parseJalaliInput } from "@/lib/jalali";
import { parseAmount } from "@/lib/rules/money";
import { addDays, formatJalaliDay, type DayKey } from "@/lib/time";

/** Amount text field that accepts Persian digits and separators and echoes the parsed value. */
export function AmountField({
  id,
  label,
  value,
  onChange,
  currency,
  optional = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  currency: string;
  optional?: boolean;
}) {
  const parsed = value.trim() ? parseAmount(value) : null;
  const invalid = value.trim() !== "" && (parsed === null || parsed < 0);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label} {optional ? <span className="text-xs text-muted-foreground">(اختیاری)</span> : null}
      </Label>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" dir="ltr" aria-invalid={invalid} required={!optional} />
      <p className={invalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
        {invalid ? "عدد نامعتبر" : parsed !== null ? `${formatNumber(parsed, 2)} ${currency}` : "\u00a0"}
      </p>
    </div>
  );
}

/** Jalali date as text (e.g. ۱۴۰۵/۰۹/۱۱) with today/yesterday shortcuts; future dates are refused. */
export function JalaliDateField({ id, value, onChange, today }: { id: string; value: string; onChange: (v: string) => void; today: DayKey }) {
  const day = parseJalaliInput(value);
  const future = day !== null && day > today;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>تاریخ</Label>
      <div className="flex gap-1.5">
        <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} dir="ltr" aria-invalid={!day || future} required className="min-w-0" />
        <Button type="button" size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => onChange(toFaDigits(formatJalaliInput(today)))}>
          امروز
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => onChange(toFaDigits(formatJalaliInput(addDays(today, -1))))}>
          دیروز
        </Button>
      </div>
      <p className={!day || future ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
        {!day ? "تاریخ شمسی به شکل ۱۴۰۵/۰۹/۱۱" : future ? "تاریخ آینده مجاز نیست" : formatJalaliDay(day)}
      </p>
    </div>
  );
}

export function useJalaliToday(today: DayKey) {
  return useState(() => toFaDigits(formatJalaliInput(today)));
}
