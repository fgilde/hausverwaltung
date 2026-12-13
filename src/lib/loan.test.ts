import { describe, expect, it } from "vitest";
import { annuityFromInitialRepayment, loanYear } from "./loan";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("loanYear", () => {
  const loan = { amount: 300000, interestRate: 3.6, monthlyPayment: 1400, startDate: d("2024-03-15") };
  it("erstes Jahr ab dem Monat nach Auszahlung (9 Raten)", () => {
    const y = loanYear(loan, 2024);
    expect(y.interest + y.principal).toBeCloseTo(9 * 1400, 2);
    expect(y.interest).toBeGreaterThan(8000);
    expect(y.balanceEnd).toBeCloseTo(300000 - y.principal, 2);
  });
  it("Folgejahr: 12 Raten, Restschuld sinkt weiter", () => {
    const a = loanYear(loan, 2024);
    const b = loanYear(loan, 2025);
    expect(b.interest + b.principal).toBeCloseTo(12 * 1400, 2);
    expect(b.balanceEnd).toBeCloseTo(a.balanceEnd - b.principal, 2);
    expect(b.interest).toBeLessThan(10800);
  });
  it("vor Auszahlung nichts", () => {
    expect(loanYear(loan, 2023)).toEqual({ interest: 0, principal: 0, balanceEnd: 0 });
  });
  it("endfällig: nur Zins, Restschuld bleibt", () => {
    expect(loanYear({ amount: 100000, interestRate: 4, monthlyPayment: 0, startDate: d("2024-12-01") }, 2025)).toEqual({ interest: 3999.96, principal: 0, balanceEnd: 100000 }); // 12 × 333,33
  });
  it("letzte Rate tilgt nur den Rest", () => {
    const y = loanYear({ amount: 1000, interestRate: 0, monthlyPayment: 300, startDate: d("2025-01-01") }, 2025);
    expect(y).toEqual({ interest: 0, principal: 1000, balanceEnd: 0 });
  });
  it("Rate unter dem Zins ist ein Fehler", () => {
    expect(() => loanYear({ amount: 100000, interestRate: 6, monthlyPayment: 100, startDate: d("2025-01-01") }, 2025)).toThrow();
  });
});

describe("annuityFromInitialRepayment", () => {
  it("300.000 € zu 3,6 % mit 2 % Tilgung", () => {
    expect(annuityFromInitialRepayment(300000, 3.6, 2)).toBe(1400);
  });
});
