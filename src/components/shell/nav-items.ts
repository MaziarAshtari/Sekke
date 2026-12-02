import {
  BarChart3,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  ListTodo,
  Settings,
  Timer,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "داشبورد", icon: LayoutDashboard, mobile: true },
  { href: "/timer", label: "تایمر", icon: Timer, mobile: true },
  { href: "/tasks", label: "کارها", icon: ListTodo, mobile: true },
  { href: "/money", label: "پول", icon: Wallet, mobile: true },
  { href: "/reconcile", label: "تطبیق بانک", icon: FileSpreadsheet },
  { href: "/stats", label: "آمار", icon: BarChart3 },
  { href: "/history", label: "تاریخچه", icon: History, mobile: true },
  { href: "/settings", label: "تنظیمات", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
