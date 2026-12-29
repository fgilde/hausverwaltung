import { describe, it, expect } from "vitest";
import { acquisitionTotals, financingInYear, suggestedAfaBasis } from "./acquisition-costs";

const items = [
  { kind: "GRUNDERWERBSTEUER", amount: 15000, date: new Date("2024-03-01T00:00:00Z") },
  { kind: "NOTAR", amount: "4200.50", date: new Date("2024-02-10T00:00:00Z") },
  { kind: "MAKLER", amount: 10710, date: new Date("2024-02-10T00:00:00Z") },
  { kind: "FINANZIERUNG", amount: 900, date: new Date("2024-02-20T00:00:00Z") },
  { kind: "NOTAR", amount: 300, date: new Date("2024-04-01T00:00:00Z") },
];

describe("acquisitionTotals", () => {
  it("summiert je Art; Finanzierung gehört nicht zu den Anschaffungsnebenkosten", () => {
    expect(acquisitionTotals(items)).toEqual({
      total: 31110.5, capitalized: 30210.5, financing: 900,
      byKind: { GRUNDERWERBSTEUER: 15000, NOTAR: 4500.5, MAKLER: 10710, FINANZIERUNG: 900 },
    });
  });

  it("ohne Posten gilt das alte Summenfeld", () => {
    expect(acquisitionTotals([], 12000)).toEqual({ total: 12000, capitalized: 12000, financing: 0, byKind: { SONSTIGES: 12000 } });
    expect(acquisitionTotals([], null).total).toBe(0);
    // Posten haben Vorrang vor dem Feld
    expect(acquisitionTotals(items.slice(0, 1), 99999).total).toBe(15000);
  });
});

describe("AfA und Finanzierung", () => {
  it("Vorschlag = (Kaufpreis + Nebenkosten) × Gebäudeanteil", () => {
    expect(suggestedAfaBasis(300000, 30210.5, 75)).toBe(247657.88);
    expect(suggestedAfaBasis(300000, 30210.5, null)).toBeNull();
    expect(suggestedAfaBasis(null, 30210.5, 75)).toBeNull();
  });

  it("Finanzierungskosten im Jahr ihres Datums", () => {
    expect(financingInYear(items, 2024)).toBe(900);
    expect(financingInYear(items, 2025)).toBe(0);
  });
});
