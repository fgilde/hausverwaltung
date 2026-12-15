import { describe, expect, it } from "vitest";
import { unitYield } from "./unit-yield";

describe("Rendite je Wohnung", () => {
  it("Anteile nach Wohnfläche", () => {
    const y = unitYield({
      area: 60,
      totalArea: 300,
      rentColdAnnual: 7200,
      purchasePrice: 500000,
      purchaseCosts: 50000,
      costsOther: 5000,
      measureCosts: 1234.5,
    });
    expect(y.share).toBe(20);
    expect(y.price).toBe(100000);
    expect(y.investment).toBe(110000);
    expect(y.costsShare).toBe(1000);
    expect(y.noi).toBe(6200);
    expect(y.gross).toBe(7.2);
    expect(y.net).toBe(5.64);
    expect(y.factor).toBe(13.9);
    expect(y.measureCosts).toBe(1234.5);
  });

  it("ohne Kaufpreis und bei Leerstand keine Quoten", () => {
    const y = unitYield({ area: 60, totalArea: 300, rentColdAnnual: 0, purchasePrice: null, purchaseCosts: null, costsOther: 0, measureCosts: 0 });
    expect(y.price).toBeNull();
    expect(y.gross).toBeNull();
    expect(y.net).toBeNull();
    expect(y.factor).toBeNull();
  });
});
