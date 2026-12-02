import type { LedgerReason, TimeCategory } from "@/generated/prisma/enums";

export const LEDGER_REASON_LABELS: Record<LedgerReason, string> = {
  SESSION: "جلسهٔ تمرکز",
  NO_SOCIAL_MEDIA: "بدون شبکهٔ اجتماعی",
  TASK_COMPLETED: "تکمیل کار",
  SLEEP_WAKE: "بیداری به‌موقع",
  SLEEP_BED: "خواب به‌موقع",
  FULL_DAY_LOGGED: "ثبت کامل روز",
  LEISURE: "تفریح",
  MONEY: "برداشت پول",
  FUN_PURCHASE: "خرید تفریحی",
  RECONCILIATION: "تطبیق بانکی",
  CORRECTION: "اصلاحیه",
};

export const CATEGORY_LABELS: Record<TimeCategory | "UNLOGGED", string> = {
  WORK: "کار",
  BREAK: "استراحت",
  WASTE: "اتلاف",
  SLEEP: "خواب",
  LEISURE: "تفریح",
  UNLOGGED: "ثبت‌نشده",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: "ایجاد",
  UPDATE: "ویرایش",
  DELETE: "حذف",
  LOGIN: "ورود",
  LOGIN_FAILED_LOCKOUT: "قفل ورود",
  LOGOUT: "خروج",
  PASSWORD_CHANGE: "تغییر رمز",
  SETTINGS_SCHEDULED: "تغییر تنظیمات",
  ESTIMATE_CHANGE_REJECTED: "تلاش ردشده برای تغییر تخمین",
  LEISURE_CONFIRMED: "تأیید ادامهٔ تفریح",
};

export const TASK_STATUS_LABELS = {
  OPEN: "باز",
  DONE: "انجام‌شده",
  CANCELLED: "لغوشده",
} as const;

export const ENTITY_LABELS: Record<string, string> = {
  AppUser: "کاربر",
  Session: "نشست",
  SettingsVersion: "تنظیمات",
  LedgerEntry: "دفتر سکه",
  TimeEntry: "ثبت زمان",
  Task: "کار",
  Income: "درآمد",
  Expense: "هزینه",
  BankImport: "تطبیق بانکی",
  BankTransaction: "تراکنش بانکی",
};

export const ESSENTIAL_CATEGORY_LABELS = {
  RENT: "اجاره",
  FOOD: "خوراک",
  BILLS: "قبض‌ها",
  TRANSPORT: "رفت‌وآمد",
  OTHER: "سایر",
} as const;

export const MONEY_KIND_LABELS = {
  INCOME: "درآمد",
  ESSENTIAL: "هزینهٔ ضروری",
  FUN: "خرید تفریحی",
  INVESTMENT: "سرمایه‌گذاری‌شده",
} as const;

export const BANK_CATEGORY_LABELS = {
  ESSENTIAL: "ضروری",
  FUN: "تفریحی (سکه)",
  INVESTMENT: "سرمایه‌گذاری",
  INCOME: "درآمد",
  TRANSFER: "انتقال بین حساب‌های خودم",
} as const;
