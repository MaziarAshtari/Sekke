import { describe, expect, it } from "vitest";
import { formatCoins, formatDuration, formatMoney, formatNumber, toEnDigits, toFaDigits } from "@/lib/format";

describe("number formatting", () => {
  it("uses Persian digits and thousands separators", () => {
    expect(formatNumber(1234567)).toBe("۱٬۲۳۴٬۵۶۷");
    expect(formatMoney(2500000, "تومان")).toBe("۲٬۵۰۰٬۰۰۰ تومان");
  });

  it("formats coins with up to two decimals and no negative zero", () => {
    expect(formatCoins(12.5)).toBe("۱۲٫۵");
    expect(formatCoins(9.255)).toBe("۹٫۲۶");
    expect(formatCoins(-0.001)).toBe("۰");
  });

  it("converts digits both ways", () => {
    expect(toFaDigits("12:30")).toBe("۱۲:۳۰");
    expect(toEnDigits("۱۲۳٤٥")).toBe("12345");
  });

  it("formats durations", () => {
    expect(formatDuration(45)).toBe("۴۵ دقیقه");
    expect(formatDuration(120)).toBe("۲ ساعت");
    expect(formatDuration(80)).toBe("۱ ساعت و ۲۰ دقیقه");
  });
});
