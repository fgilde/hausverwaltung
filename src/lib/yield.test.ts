import { describe, expect, it } from "vitest";
import { yieldKpis, yieldYear } from "./yield";

const y = yieldYear({ year: 2025, rentCold: 24000, umlagen: 5200, costsAllocable: 5000, costsOther: 3000, interest: 9000, principal: 6000, balanceEnd: 250000 });

describe("yieldYear", () => {
  it("Reinertrag, NK-Saldo, Cashflow", () => {
    expect(y.noi).toBe(21000);
    expect(y.nkBalance).toBe(200);
    expect(y.cashflow).toBe(21000 + 200 - 9000 - 6000);
  });
});

describe("yieldKpis", () => {
  it("Brutto, Netto, Eigenkapital, Faktor", () => {
    const k = yieldKpis({ purchasePrice: 400000, purchaseCosts: 40000, loanTotal: 300000, annualRentPlanned: 24000, year: y });
    expect(k).toEqual({ investment: 440000, equity: 140000, gross: 6, net: 4.77, roe: 8.57, factor: 16.7 });
  });
  it("ohne Kaufpreis keine Renditen", () => {
    const k = yieldKpis({ purchasePrice: null, purchaseCosts: null, loanTotal: 0, annualRentPlanned: 24000, year: y });
    expect(k).toEqual({ investment: null, equity: null, gross: null, net: null, roe: null, factor: null });
  });
  it("voll finanziert: keine EK-Rendite", () => {
    expect(yieldKpis({ purchasePrice: 100000, purchaseCosts: 10000, loanTotal: 120000, annualRentPlanned: 6000, year: y }).roe).toBeNull();
  });
});
