import type { Settings } from "@/lib/settings/schema";

export type FieldKind = "int" | "number" | "time" | "text";

export type SettingsField = {
  key: keyof Settings;
  label: string;
  kind: FieldKind;
  unit?: string;
  hint?: string;
  step?: number;
};

export type SettingsGroup = { title: string; description?: string; fields: SettingsField[] };

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    title: "جلسهٔ تمرکز",
    fields: [
      { key: "focusMinutes", label: "طول جلسه", kind: "int", unit: "دقیقه" },
      { key: "fullSessionCoins", label: "سکهٔ جلسهٔ کامل", kind: "number", unit: "سکه", step: 0.5 },
      { key: "perMinuteCoins", label: "سکه به ازای هر دقیقه (جلسهٔ کوتاه)", kind: "number", unit: "سکه", step: 0.05 },
      { key: "minSessionMinutes", label: "حداقل طول جلسهٔ سکه‌دار", kind: "int", unit: "دقیقه" },
      { key: "noSocialMediaBonus", label: "پاداش بدون شبکهٔ اجتماعی", kind: "number", unit: "سکه", step: 0.5 },
      { key: "multiplierFromSession", label: "ضریب از جلسهٔ شمارهٔ", kind: "int" },
      { key: "sessionMultiplier", label: "ضریب جلسه‌های بعدی", kind: "number", step: 0.05 },
    ],
  },
  {
    title: "استراحت",
    description: "استراحت تا سقف مجاز ثبت می‌شود و بیش از آن خودکار اتلاف است.",
    fields: [
      { key: "breakFreeMinutes", label: "استراحت عادی", kind: "int", unit: "دقیقه" },
      { key: "breakMaxMinutes", label: "سقف استراحت (با مهلت اضافه)", kind: "int", unit: "دقیقه" },
    ],
  },
  {
    title: "خواب",
    fields: [
      { key: "targetBedTime", label: "ساعت هدف خواب", kind: "time" },
      { key: "targetWakeTime", label: "ساعت هدف بیداری", kind: "time" },
      { key: "sleepWindowMinutes", label: "بازهٔ مجاز (±)", kind: "int", unit: "دقیقه" },
      { key: "bedBonus", label: "پاداش خواب به‌موقع", kind: "number", unit: "سکه", step: 0.5 },
      { key: "wakeBonus", label: "پاداش بیداری به‌موقع", kind: "number", unit: "سکه", step: 0.5 },
      { key: "minSleepMinutesForBonus", label: "حداقل خواب برای پاداش", kind: "int", unit: "دقیقه", hint: "چرت‌های کوتاه‌تر پاداش ندارند." },
    ],
  },
  {
    title: "ثبت کامل روز",
    fields: [
      { key: "fullDayBonus", label: "پاداش ثبت کامل روز", kind: "number", unit: "سکه", step: 0.5 },
      { key: "fullDayMaxUnloggedMinutes", label: "حداکثر زمان ثبت‌نشده", kind: "int", unit: "دقیقه" },
      { key: "fullDayMinWakingMinutes", label: "حداقل طول روز بیداری", kind: "int", unit: "دقیقه" },
    ],
  },
  {
    title: "ثبت دستی و قفل روز",
    fields: [
      { key: "manualWindowMinutes", label: "بازهٔ ثبت دستی (گذشته)", kind: "int", unit: "دقیقه" },
      { key: "manualMaxMinutesPerDay", label: "سقف ثبت دستی روزانه", kind: "int", unit: "دقیقه" },
      { key: "dayLockHours", label: "قفل روز پس از پایان آن", kind: "int", unit: "ساعت" },
    ],
  },
  {
    title: "کارها",
    fields: [
      { key: "coinsPerTaskHour", label: "سکه به ازای هر ساعت تخمین", kind: "number", unit: "سکه", step: 0.5 },
      { key: "taskMinWorkRatio", label: "حداقل نسبت کار واقعی به تخمین", kind: "number", step: 0.05, hint: "عددی بین ۰ و ۱" },
    ],
  },
  {
    title: "خرج سکه",
    fields: [
      { key: "leisureMinutesPerCoin", label: "دقیقهٔ تفریح به ازای هر سکه", kind: "number", unit: "دقیقه", step: 0.5 },
      {
        key: "leisureConfirmAfterMinutes",
        label: "پرسش «هنوز در تفریحید؟» پس از",
        kind: "int",
        unit: "دقیقه",
        hint: "تایمر متوقف نمی‌شود و همچنان سکه کم می‌کند.",
      },
      { key: "coinsPerPercent", label: "سکه به ازای ۱٪ مبلغ مرجع", kind: "number", unit: "سکه", step: 1 },
      { key: "referenceMonths", label: "ماه‌های مبنای مبلغ مرجع", kind: "int", unit: "ماه" },
    ],
  },
  {
    title: "پول",
    fields: [
      { key: "currencyLabel", label: "نام واحد پول", kind: "text" },
      { key: "investmentRatio", label: "سهم سرمایه‌گذاری از درآمد", kind: "number", step: 0.05, hint: "عددی بین ۰ و ۱" },
    ],
  },
];
