import { describe, expect, it } from "vitest";
import { billingPeriod, billingPeriodLabel, billingYearOf, normalizeStartMonth, serviceShare, servicePeriodError, servicePeriodPresets } from "./billing-period";
import { leaseYearShare, monthsActiveInYear, personSlices } from "./allocation/statement";
import { paidPrepaymentForLeaseYear, prepaymentForLeaseYear, type PaidCharge } from "./rent-components";

const d = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe("billingPeriod (abweichender Abrechnungszeitraum)", () => {
  it("Startmonat 1 = Kalenderjahr wie bisher", () => {
    const p = billingPeriod(2025);
    expect(p.start.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(p.end.toISOString()).toBe("2025-12-31T23:59:59.000Z");
    expect(p.label).toBe("2025");
    expect(p.text).toBe("01.01.2025 – 31.12.2025");
  });

  it("Startmonat Mai: 01.05.2025 – 30.04.2026, Label 2025/26", () => {
    const p = billingPeriod(2025, 5);
    expect(p.start.toISOString()).toBe("2025-05-01T00:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-04-30T23:59:59.000Z");
    expect(p.endExclusive.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    expect(p.label).toBe("2025/26");
    expect(p.text).toBe("01.05.2025 – 30.04.2026");
  });

  it("Label über die Jahrhundertgrenze zweistellig", () => {
    expect(billingPeriodLabel(2099, 7)).toBe("2099/00");
  });

  it("ungültige Startmonate fallen auf Januar zurück", () => {
    expect(normalizeStartMonth(0)).toBe(1);
    expect(normalizeStartMonth(13)).toBe(1);
    expect(normalizeStartMonth("5")).toBe(5);
    expect(normalizeStartMonth(undefined)).toBe(1);
  });

  it("Abrechnungsjahr eines Datums", () => {
    expect(billingYearOf(d("2026-03-15"), 5)).toBe(2025);
    expect(billingYearOf(d("2026-05-01"), 5)).toBe(2026);
    expect(billingYearOf(d("2026-03-15"), 1)).toBe(2026);
  });
});

describe("Rechnung mit Startmonat Mai", () => {
  it("monthsActiveInYear: ganzjährig 12, Einzug 01.11.2025 = 6 (Nov–Apr)", () => {
    expect(monthsActiveInYear(d("2020-01-01"), null, 2025, 5)).toBe(12);
    expect(monthsActiveInYear(d("2025-11-01"), null, 2025, 5)).toBe(6);
    // Auszug 31.07.2025 = Mai–Jul
    expect(monthsActiveInYear(d("2020-01-01"), d("2025-07-31"), 2025, 5)).toBe(3);
    // Vertrag nur im Kalenderjahr davor
    expect(monthsActiveInYear(d("2024-01-01"), d("2025-04-30"), 2025, 5)).toBe(0);
  });

  it("monthsActiveInYear ohne Startmonat unverändert (Kalenderjahr)", () => {
    expect(monthsActiveInYear(d("2025-11-01"), null, 2025)).toBe(2);
  });

  it("leaseYearShare: Einzug 15.07.2025 nach Tagen (290/365)", () => {
    // 15.07.2025 – 30.04.2026 = 290 Tage, Zeitraum 01.05.2025 – 30.04.2026 = 365 Tage
    expect(leaseYearShare(d("2025-07-15"), null, 2025, 5).label).toBe("290/365 Tage");
    expect(leaseYearShare(d("2025-11-01"), null, 2025, 5)).toEqual({ fraction: 0.5, label: "6/12" });
  });

  it("personSlices: Wechsel am 01.11.2025 teilt den Zeitraum hälftig", () => {
    const leases = [
      { id: "a", startDate: d("2020-01-01"), endDate: d("2025-10-31"), personCount: 2 },
      { id: "b", startDate: d("2025-11-01"), endDate: null, personCount: 1 },
    ];
    const slices = personSlices(leases, 2025, 5);
    expect(slices.map((s) => s.leaseId)).toEqual(["a", "b"]);
    expect(slices[0].fraction + slices[1].fraction).toBeCloseTo(1, 10);
    expect(slices[0].fraction).toBeCloseTo(0.5, 10); // 01.05.–31.10.2025 = 6 Monate
  });

  it("prepaymentForLeaseYear: NK-Erhöhung zum 01.01.2026 liegt mitten im Zeitraum", () => {
    const comps = [
      { type: "NEBENKOSTEN", amount: 100, effectiveDate: null, endDate: d("2025-12-31") },
      { type: "NEBENKOSTEN", amount: 130, effectiveDate: d("2026-01-01"), endDate: null },
    ];
    // Mai–Dez 8 × 100 + Jan–Apr 4 × 130 = 1.320
    expect(prepaymentForLeaseYear(comps, d("2020-01-01"), null, 2025, 5)).toBe(1320);
    // Kalenderjahr 2025 unverändert: 12 × 100
    expect(prepaymentForLeaseYear(comps, d("2020-01-01"), null, 2025)).toBe(1200);
  });

  it("paidPrepaymentForLeaseYear zählt Sollstellungen Mai bis April", () => {
    const comps = [{ type: "NEBENKOSTEN", amount: 100, effectiveDate: null, endDate: null }];
    const charges: PaidCharge[] = [];
    for (let i = 0; i < 14; i++) {
      // Apr 2025 … Mai 2026: die Monate außerhalb dürfen nicht zählen
      const due = new Date(Date.UTC(2025, 3 + i, 1));
      charges.push({ type: "NEBENKOSTEN", dueDate: due, amount: 100, paid: 100, description: "Nebenkosten-Vorauszahlung" });
    }
    expect(paidPrepaymentForLeaseYear(comps, d("2020-01-01"), null, 2025, charges, 5)).toBe(1200);
  });
});

describe("serviceShare (Leistungszeitraum)", () => {
  const p = billingPeriod(2025, 5); // 01.05.2025 – 30.04.2026
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  it("Kalenderjahr 2025 im Zeitraum Mai–April: 245 von 365 Tagen", () => {
    const s = serviceShare(d("2025-01-01"), d("2025-12-31"), p);
    expect(s).toMatchObject({ days: 245, totalDays: 365, text: "01.05.2025 – 31.12.2025" });
    expect(Math.round(1000 * s.fraction * 100) / 100).toBe(671.23);
  });

  it("Kalenderjahr 2026: 120 von 365 Tagen", () => {
    const s = serviceShare(d("2026-01-01"), d("2026-12-31"), p);
    expect(s.days).toBe(120);
    expect(Math.round(2000 * s.fraction * 100) / 100).toBe(657.53);
  });

  it("Quartal teilweise: April–Juni 2025 → 61 von 91 Tagen", () => {
    const s = serviceShare(d("2025-04-01"), d("2025-06-30"), p);
    expect([s.days, s.totalDays]).toEqual([61, 91]);
    expect(Math.round(910 * s.fraction * 100) / 100).toBe(610);
  });

  it("ganz innerhalb = voll, ganz außerhalb = 0", () => {
    expect(serviceShare(d("2025-05-01"), d("2026-04-30"), p).fraction).toBe(1);
    expect(serviceShare(d("2024-01-01"), d("2024-12-31"), p)).toMatchObject({ days: 0, fraction: 0, text: "" });
  });

  it("Prüfung: beide oder keins, Reihenfolge", () => {
    expect(servicePeriodError()).toBeNull();
    expect(servicePeriodError(d("2025-01-01"))).toMatch(/Beginn und Ende/);
    expect(servicePeriodError(d("2025-02-01"), d("2025-01-01"))).toMatch(/vor dem Beginn/);
    expect(servicePeriodError(d("2025-01-01"), d("2025-01-01"))).toBeNull();
  });
});

describe("servicePeriodPresets", () => {
  it("Kalenderjahr als Abrechnungszeitraum: kein doppeltes Kalenderjahr, 2 Halbjahre, 4 Quartale, 12 Monate", () => {
    const p = servicePeriodPresets(2025, 1);
    expect(p[0]).toEqual({ kind: "billing", year: 2025, index: 0, start: "2025-01-01", end: "2025-12-31" });
    expect(p.filter((x) => x.kind === "calendar")).toHaveLength(0);
    expect(p.filter((x) => x.kind === "half")).toHaveLength(2);
    expect(p.filter((x) => x.kind === "quarter")).toHaveLength(4);
    expect(p.filter((x) => x.kind === "month")).toHaveLength(12);
    expect(p.find((x) => x.kind === "month" && x.index === 2)).toMatchObject({ start: "2025-02-01", end: "2025-02-28" });
  });

  it("Abrechnung Mai–April: beide Kalenderjahre und nur die berührten Quartale und Monate", () => {
    const p = servicePeriodPresets(2025, 5);
    expect(p[0]).toMatchObject({ kind: "billing", start: "2025-05-01", end: "2026-04-30" });
    expect(p.filter((x) => x.kind === "calendar").map((x) => x.year)).toEqual([2025, 2026]);
    expect(p.filter((x) => x.kind === "quarter").map((x) => `${x.index}/${x.year}`)).toEqual(["2/2025", "3/2025", "4/2025", "1/2026", "2/2026"]);
    const months = p.filter((x) => x.kind === "month");
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ year: 2025, index: 5 });
    expect(months[11]).toMatchObject({ year: 2026, index: 4, start: "2026-04-01", end: "2026-04-30" });
  });

  it("Schaltjahr: Februar endet am 29.", () => {
    expect(servicePeriodPresets(2028, 1).find((x) => x.kind === "month" && x.index === 2)?.end).toBe("2028-02-29");
  });
});
