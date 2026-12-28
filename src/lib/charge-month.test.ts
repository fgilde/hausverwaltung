import { describe, expect, it } from "vitest";
import { MONTH_RE } from "./schemas";
import { chargeMonthOptions, nextChargeMonth } from "./charge-month";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("charge month", () => {
  it("proposes the month after the latest charge, otherwise the current month", () => {
    expect(nextChargeMonth(d("2026-11-01"), d("2026-12-28"))).toBe("2026-12");
    expect(nextChargeMonth(d("2027-12-01"), d("2026-12-28"))).toBe("2028-01");
    expect(nextChargeMonth(null, d("2026-12-28"))).toBe("2026-12");
  });
  it("offers named months around the proposal, newest first", () => {
    const o = chargeMonthOptions("2026-12", "de");
    expect(o[0]).toEqual({ value: "2027-12", label: "Dezember 2027" });
    expect(o.find((x) => x.value === "2026-12")?.label).toBe("Dezember 2026");
    expect(o.at(-1)?.value).toBe("2024-12");
    expect(o.every((x) => MONTH_RE.test(x.value))).toBe(true);
  });
  it("rejects month 13 and 00", () => {
    expect(MONTH_RE.test("2026-13")).toBe(false);
    expect(MONTH_RE.test("2026-00")).toBe(false);
    expect(MONTH_RE.test("2026-09")).toBe(true);
  });
});
