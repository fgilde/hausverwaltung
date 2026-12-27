import { describe, expect, it } from "vitest";
import { amountHistory, noticeDeadline, paymentOverdue } from "./contracts";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("Verträge", () => {
  it("Betragsverlauf zeigt nur Änderungen mit Prozent", () => {
    const h = amountHistory([
      { date: d("2025-02-01"), amount: 100 },
      { date: d("2025-01-01"), amount: 100 },
      { date: d("2025-03-01"), amount: 110 },
      { date: d("2025-04-01"), amount: 110 },
    ]);
    expect(h.map((x) => [x.date.toISOString().slice(0, 10), x.amount, x.change])).toEqual([["2025-01-01", 100, null], ["2025-03-01", 110, 10]]);
  });
  it("Kündigungsfrist und fehlende Zahlung", () => {
    expect(noticeDeadline(d("2026-12-31"), 3)?.toISOString().slice(0, 10)).toBe("2026-09-30");
    expect(noticeDeadline(null, 3)).toBeNull();
    const c = { interval: 1, startDate: d("2025-01-01"), active: true };
    expect(paymentOverdue(c, d("2026-11-01"), d("2026-12-10"))).toBe(false);
    expect(paymentOverdue(c, d("2026-11-01"), d("2026-12-12"))).toBe(true);
    expect(paymentOverdue({ ...c, interval: null }, null, d("2030-01-01"))).toBe(false);
  });
});

describe("noticeDeadline am Monatsende", () => {
  it("31.12. minus 3 Monate = 30.09.", () => {
    expect(noticeDeadline(new Date("2027-12-31T00:00:00Z"), 3)?.toISOString().slice(0, 10)).toBe("2027-09-30");
    expect(noticeDeadline(new Date("2027-05-31T00:00:00Z"), 3)?.toISOString().slice(0, 10)).toBe("2027-02-28");
    expect(noticeDeadline(new Date("2027-06-15T00:00:00Z"), 1)?.toISOString().slice(0, 10)).toBe("2027-05-15");
  });
});
