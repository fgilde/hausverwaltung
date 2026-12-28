import { describe, expect, it } from "vitest";
import { componentActive, monthCharges, monthShare, monthlyPrepaymentAt, paidPrepaymentForLeaseYear, prepaymentForLeaseYear, prepaymentKind, recurringComponentAmountAt, reductionInMonth, rentColdAt, warmReductionFraction, warmReductionShare } from "./rent-components";

const d = (value: string) => new Date(`${value}T00:00:00.000Z`);
const c = (type: string, amount: number, effectiveDate: string | null = null, endDate: string | null = null) => ({
  type, amount, effectiveDate: effectiveDate ? d(effectiveDate) : null, endDate: endDate ? d(endDate) : null,
});

describe("rent component timelines (#87)", () => {
  // 220 € bis Juni, ab 1. Juli 270 € (Anpassung beendet den alten Wert zum Vortag)
  const components = [
    c("NEBENKOSTEN", 220, null, "2026-06-30"),
    c("NEBENKOSTEN", 270, "2026-07-01"),
    c("HEIZKOSTEN", 0),
    c("STELLPLATZ", 60),
  ];

  it("uses the value valid in each calendar month", () => {
    expect(monthlyPrepaymentAt(components, d("2026-06-01"))).toBe(220);
    expect(monthlyPrepaymentAt(components, d("2026-07-01"))).toBe(270);
  });

  it("calculates 2,940 EUR for a 220 -> 270 EUR change on 1 July", () => {
    expect(prepaymentForLeaseYear(components, d("2026-01-01"), null, 2026)).toBe(2940);
  });

  it("keeps undated components additive, also of the same type (150 + 20 cable)", () => {
    const legacy = [c("NEBENKOSTEN", 150), c("NEBENKOSTEN", 20)];
    expect(monthlyPrepaymentAt(legacy, d("2026-03-01"))).toBe(170);
    expect(prepaymentForLeaseYear(legacy, d("2026-01-01"), null, 2026)).toBe(2040);
  });

  it("does not treat parking rent as a service-charge prepayment", () => {
    expect(prepaymentForLeaseYear([c("NEBENKOSTEN", 220), c("STELLPLATZ", 60)], d("2026-01-01"), null, 2026)).toBe(2640);
  });

  it("a change in the middle of a month starts with the next month", () => {
    const mid = [c("NEBENKOSTEN", 100, null, "2026-05-14"), c("NEBENKOSTEN", 130, "2026-05-15")];
    expect(monthlyPrepaymentAt(mid, d("2026-05-20"))).toBe(100);
    expect(monthlyPrepaymentAt(mid, d("2026-06-01"))).toBe(130);
  });

  it("an ended component (parking space given up) only counts until its end", () => {
    const parking = c("STELLPLATZ", 60, null, "2026-03-31");
    expect(componentActive(parking, d("2026-03-01"))).toBe(true);
    expect(componentActive(parking, d("2026-04-01"))).toBe(false);
  });

  it("warm-rent components for the current month", () => {
    expect(recurringComponentAmountAt(components, d("2026-11-28"))).toBe(330);
  });
});

describe("pro-rata months and split charges (#108, #109)", () => {
  const lease = (start: string, end: string | null = null) => ({
    rentCold: 400, startDate: d(start), endDate: end ? d(end) : null,
    components: [c("NEBENKOSTEN", 100, start), c("STELLPLATZ", 30)],
  });

  it("move-in on the 15th: 17 of 31 days in August", () => {
    expect(monthShare(d("2026-08-15"), null, 2026, 7)).toBeCloseTo(17 / 31);
    expect(monthCharges(lease("2026-08-15"), 2026, 7, false)).toEqual([
      { type: "MIETE", amount: 290.65, description: "Miete (anteilig 17/31 Tage)" },
    ]);
  });

  it("move-out on the 14th and move-in on the 15th add up to one month", () => {
    const a = monthCharges(lease("2026-01-01", "2026-08-14"), 2026, 7, false)[0].amount;
    const b = monthCharges(lease("2026-08-15"), 2026, 7, false)[0].amount;
    expect(a + b).toBeCloseTo(530, 1);
  });

  it("heating prepayment above 0 gets its own charge when split (#304)", () => {
    const withHeating = { ...lease("2026-01-01"), components: [c("NEBENKOSTEN", 100, "2026-01-01"), c("HEIZKOSTEN", 60, "2026-01-01")] };
    expect(monthCharges(withHeating, 2026, 8, true)).toEqual([
      { type: "MIETE", amount: 400 },
      { type: "NEBENKOSTEN", amount: 100, description: "Nebenkosten-Vorauszahlung" },
      { type: "NEBENKOSTEN", amount: 60, description: "Heizkosten-Vorauszahlung" },
    ]);
    // ohne Trennung alles in einer Miete
    expect(monthCharges(withHeating, 2026, 8, false)).toEqual([{ type: "MIETE", amount: 560 }]);
    // Heizkosten 0 (Mieter rechnet direkt mit dem Versorger ab): kein dritter Posten
    const zero = { ...lease("2026-01-01"), components: [c("NEBENKOSTEN", 100, "2026-01-01"), c("HEIZKOSTEN", 0, "2026-01-01")] };
    expect(monthCharges(zero, 2026, 8, true).map((x) => x.description ?? x.type)).toEqual(["MIETE", "Nebenkosten-Vorauszahlung"]);
  });

  it("warm rent reduction splits across rent, service and heating charges", () => {
    const withHeating = {
      ...lease("2026-01-01"),
      components: [c("NEBENKOSTEN", 100, "2026-01-01"), c("HEIZKOSTEN", 100, "2026-01-01")],
      reductions: [{ from: d("2026-09-01"), to: d("2026-09-30"), pct: 10, amount: null, warm: true }],
    };
    const r = monthCharges(withHeating, 2026, 8, true);
    // 600 warm, 10 % = 60: Kaltmiete 40, NK 10, HK 10
    expect(r.map((x) => x.amount)).toEqual([360, 90, 90]);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBe(540);
  });

  it("full month unchanged, split into cold rent and service charges", () => {
    expect(monthCharges(lease("2026-01-01"), 2026, 8, false)).toEqual([{ type: "MIETE", amount: 530 }]);
    expect(monthCharges(lease("2026-01-01"), 2026, 8, true)).toEqual([
      { type: "MIETE", amount: 400 },
      { type: "MIETE", amount: 30, description: "Stellplatz" },
      { type: "NEBENKOSTEN", amount: 100, description: "Nebenkosten-Vorauszahlung" },
    ]);
  });

  it("flat rate gets its own service charge item but is no prepayment", () => {
    const l = { rentCold: 400, startDate: d("2026-01-01"), endDate: null, components: [c("PAUSCHALE", 80)] };
    expect(monthCharges(l, 2026, 0, true)[1]).toEqual({ type: "NEBENKOSTEN", amount: 80, description: "Betriebskostenpauschale" });
    expect(prepaymentKind(monthCharges(l, 2026, 0, true)[1])).toBe("PAUSCHALE");
    expect(prepaymentForLeaseYear(l.components, l.startDate, null, 2026)).toBe(0);
  });

  it("prepayment in the move-in month is pro rata", () => {
    expect(prepaymentForLeaseYear([c("NEBENKOSTEN", 100, "2026-08-15")], d("2026-08-15"), null, 2026)).toBe(454.84);
  });
});

describe("paid prepayments (#113)", () => {
  const comps = [c("NEBENKOSTEN", 100)];
  const due = (m: number) => new Date(Date.UTC(2026, m, 3));
  const paid = (start: Date, charges: Parameters<typeof paidPrepaymentForLeaseYear>[4]) =>
    paidPrepaymentForLeaseYear(comps, start, null, 2026, charges);

  it("combined rent: full payment counts the whole prepayment, half payment half of it", () => {
    const rent = (m: number, p: number) => ({ type: "MIETE", dueDate: due(m), amount: 500, paid: p });
    expect(paid(d("2026-01-01"), [rent(0, 500), rent(1, 250), rent(2, 0)])).toBe(150);
  });

  it("separate prepayment charge counts everything paid on it, also above the agreed amount", () => {
    const nk = (m: number, p: number) => ({ type: "NEBENKOSTEN", dueDate: due(m), amount: 100, paid: p, description: "Nebenkosten-Vorauszahlung" });
    expect(paid(d("2026-01-01"), [nk(0, 100), nk(1, 120), nk(2, 40), { type: "MIETE", dueDate: due(2), amount: 400, paid: 0 }])).toBe(260);
  });

  it("overpaid rent is not counted as prepayment", () => {
    const nk = { type: "NEBENKOSTEN", dueDate: due(0), amount: 100, paid: 100, description: "Nebenkosten-Vorauszahlung" };
    expect(paid(d("2026-01-01"), [nk, { type: "MIETE", dueDate: due(0), amount: 400, paid: 450 }])).toBe(100);
    expect(paid(d("2026-01-01"), [{ type: "MIETE", dueDate: due(0), amount: 500, paid: 600 }])).toBe(100);
  });

  it("no charges means nothing paid; other years are ignored", () => {
    expect(paid(d("2026-01-01"), [])).toBe(0);
    expect(paid(d("2025-01-01"), [{ type: "MIETE", dueDate: new Date(Date.UTC(2025, 11, 3)), amount: 500, paid: 500 }])).toBe(0);
  });

  it("pro-rata move-in month uses the pro-rata prepayment", () => {
    expect(paid(d("2026-08-15"), [{ type: "MIETE", dueDate: due(7), amount: 290.65, paid: 290.65 }])).toBe(54.84);
  });
});

describe("Staffelmiete zum Datum (#151)", () => {
  const adj = (date: string, rent: number, type = "STAFFEL", applied = false) => ({ type, effectiveDate: new Date(date), newRentCold: rent, applied });
  const l = { rentCold: 500, startDate: new Date("2025-01-01"), endDate: null, components: [], adjustments: [adj("2026-03-01", 550), adj("2027-03-01", 600)] };

  it("vor der Staffel die alte, ab dem Monat der Staffel die neue Kaltmiete, auch nicht angewandt", () => {
    expect(monthCharges(l, 2026, 1, false)[0].amount).toBe(500);
    expect(monthCharges(l, 2026, 2, false)[0].amount).toBe(550);
    expect(monthCharges(l, 2027, 5, false)[0].amount).toBe(600);
  });

  it("Indexanpassung erst, wenn angewandt", () => {
    expect(rentColdAt(500, [adj("2026-01-01", 520, "INDEX")], new Date("2026-06-01"))).toBe(500);
    expect(rentColdAt(520, [adj("2026-01-01", 520, "INDEX", true)], new Date("2026-06-01"))).toBe(520);
  });

  it("Staffel zur Monatsmitte gilt ab dem Folgemonat", () => {
    expect(rentColdAt(500, [adj("2026-03-15", 550)], new Date("2026-03-01"))).toBe(500);
    expect(rentColdAt(500, [adj("2026-03-15", 550)], new Date("2026-04-01"))).toBe(550);
  });
});

describe("Mietminderung", () => {
  const base = { rentCold: 500, startDate: new Date("2026-01-01"), endDate: null, components: [{ type: "NEBENKOSTEN", amount: 100, effectiveDate: null, endDate: null }] };
  it("ganzer Monat, Prozent der Warmmiete", () => {
    const l = { ...base, reductions: [{ from: new Date("2026-03-01"), to: null, pct: 10, amount: null, warm: true }] };
    expect(monthCharges(l, 2026, 3, false)).toEqual([{ type: "MIETE", amount: 540, description: "Miete, Mietminderung 10 %" }]);
    expect(monthCharges(l, 2026, 1, false)).toEqual([{ type: "MIETE", amount: 600 }]);
  });
  it("anteilig nach Tagen, Basis Kaltmiete, getrennte Posten", () => {
    // 1.–15. Juni = 15/30 Tage, 20 % von 500 = 100 → 50
    const l = { ...base, reductions: [{ from: new Date("2026-06-01"), to: new Date("2026-06-15"), pct: 20, amount: null, warm: false }] };
    expect(monthCharges(l, 2026, 5, true)[0]).toEqual({ type: "MIETE", amount: 450, description: "Kaltmiete, Mietminderung 20 %" });
  });
  it("getrennte Posten: Minderung der Bruttomiete trifft Kaltmiete und Vorauszahlung im Verhältnis", () => {
    // 20 % von 600 = 120: Kaltmiete 500 → 400, Vorauszahlung 100 → 80
    const l = { ...base, reductions: [{ from: new Date("2026-03-01"), to: null, pct: 20, amount: null, warm: true }] };
    expect(monthCharges(l, 2026, 3, true)).toEqual([
      { type: "MIETE", amount: 400, description: "Kaltmiete, Mietminderung 20 %" },
      { type: "NEBENKOSTEN", amount: 80, description: "Nebenkosten-Vorauszahlung, Mietminderung 20 %" },
    ]);
  });
  it("Abrechnung: Vorauszahlung und Quote der Betriebskosten sinken mit der Minderung der Bruttomiete", () => {
    // 20 % im März und April 2026: Vorauszahlung 12 × 100 − 2 × 20 = 1160; Quote (31 + 30) × 0,2 / 365
    const l = { ...base, reductions: [{ from: new Date("2026-03-01"), to: new Date("2026-04-30"), pct: 20, amount: null, warm: true }] };
    expect(prepaymentForLeaseYear(l.components, l.startDate, null, 2026, 1, (m) => warmReductionFraction(l, 2026, m))).toBe(1160);
    expect(warmReductionShare(l, 2026)).toBeCloseTo((61 * 0.2) / 365, 10);
    // Minderung nur der Kaltmiete lässt die Betriebskosten unberührt
    expect(warmReductionShare({ ...l, reductions: [{ ...l.reductions[0], warm: false }] }, 2026)).toBe(0);
  });
  it("fester Betrag", () => {
    const l = { ...base, reductions: [{ from: new Date("2026-01-01"), to: null, pct: null, amount: 75, warm: true }] };
    expect(reductionInMonth(l.reductions, { warm: 600, cold: 500 }, l.startDate, null, 2026, 0).amount).toBe(75);
  });
});
