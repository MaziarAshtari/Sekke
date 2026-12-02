/**
 * A fake Blu Bank-style statement for tests and manual testing. All data is invented.
 * Layout mirrors a typical Blu export: title lines, a Persian header row, Jalali dates with
 * Persian digits, separate withdrawal/deposit columns and amounts in Rial.
 */
import writeXlsxFile from "write-excel-file/node";

export type FixtureRow = { date: string; time: string; description: string; debitRial: number | null; creditRial: number | null; balanceRial: number };

const fa = (s: string | number) => String(s).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const grouped = (n: number) => fa(n.toLocaleString("en-US")).replace(/,/g, "٬");

/** Transactions in Azar 1405 (late Nov / Dec 2026). */
export const FIXTURE_ROWS: FixtureRow[] = [
  { date: "1405/09/01", time: "09:12:44", description: "واریز حقوق - شرکت نمونه", debitRial: null, creditRial: 400_000_000, balanceRial: 412_000_000 },
  { date: "1405/09/02", time: "13:05:10", description: "خرید - سوپرمارکت نمونه", debitRial: 8_500_000, creditRial: null, balanceRial: 403_500_000 },
  { date: "1405/09/03", time: "20:41:02", description: "خرید - رستوران نمونه", debitRial: 12_000_000, creditRial: null, balanceRial: 391_500_000 },
  { date: "1405/09/05", time: "10:00:00", description: "انتقال به حساب دیگر", debitRial: 50_000_000, creditRial: null, balanceRial: 341_500_000 },
  { date: "1405/09/05", time: "18:30:00", description: "خرید - کافه نمونه", debitRial: 1_500_000, creditRial: null, balanceRial: 340_000_000 },
  { date: "1405/09/05", time: "18:30:00", description: "خرید - کافه نمونه", debitRial: 1_500_000, creditRial: null, balanceRial: 338_500_000 },
  { date: "1405/09/07", time: "08:15:00", description: "پرداخت قبض برق", debitRial: 3_200_000, creditRial: null, balanceRial: 335_300_000 },
  { date: "1405/09/08", time: "16:20:00", description: "واریز از حساب دیگر", debitRial: null, creditRial: 20_000_000, balanceRial: 355_300_000 },
];

/** Build the workbook; `rows` defaults to the fixture transactions. */
export async function buildBluSampleXlsx(rows: FixtureRow[] = FIXTURE_ROWS): Promise<Buffer> {
  const header = ["ردیف", "تاریخ", "ساعت", "شرح تراکنش", "برداشت (ریال)", "واریز (ریال)", "مانده (ریال)"];
  const data = [
    [{ value: "صورت‌حساب سپردهٔ بلو (نمونهٔ ساختگی)" }],
    [{ value: "شماره حساب: ۰۰۰۰-نمونه" }],
    [],
    header.map((h) => ({ value: h })),
    ...rows.map((r, i) => [
      { value: fa(i + 1) },
      { value: fa(r.date) },
      { value: fa(r.time) },
      { value: r.description },
      r.debitRial === null ? null : { value: grouped(r.debitRial) },
      r.creditRial === null ? null : { value: grouped(r.creditRial) },
      { value: grouped(r.balanceRial) },
    ]),
    [],
    [{ value: "" }, { value: "جمع" }, null, null, { value: grouped(rows.reduce((s, r) => s + (r.debitRial ?? 0), 0)) }],
  ];
  return writeXlsxFile(data, { sheet: "Statement", rightToLeft: true } as never).toBuffer();
}
