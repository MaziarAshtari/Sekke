const FA_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toFaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

/** Convert Persian/Arabic-Indic digits in user input to ASCII digits. */
export function toEnDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

const formatters = new Map<number, Intl.NumberFormat>();

/** Persian digits with thousands separators. */
export function formatNumber(value: number, maxFractionDigits = 0): string {
  let f = formatters.get(maxFractionDigits);
  if (!f) {
    f = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: maxFractionDigits });
    formatters.set(maxFractionDigits, f);
  }
  const rounded = Number(value.toFixed(maxFractionDigits));
  // Avoid rendering "-۰".
  return f.format(rounded === 0 ? 0 : rounded);
}

export function formatCoins(value: number): string {
  return formatNumber(value, 2);
}

export function formatMoney(value: number, currencyLabel: string): string {
  return `${formatNumber(value)} ${currencyLabel}`;
}

/** Minutes as e.g. "۱ ساعت و ۲۰ دقیقه". */
export function formatDuration(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${formatNumber(r)} دقیقه`;
  if (r === 0) return `${formatNumber(h)} ساعت`;
  return `${formatNumber(h)} ساعت و ${formatNumber(r)} دقیقه`;
}
