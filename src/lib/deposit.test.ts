import { describe, it, expect } from "vitest";
import { depositInterest, depositCap, depositInstallments, depositSettlement } from "./deposit";

describe("depositInterest", () => {
  it("1 Jahr, 2% auf 2400 = 48", () => {
    expect(depositInterest(2400, 2, new Date("2025-01-01"), new Date("2026-01-01"))).toBe(48);
  });

  it("kein Zinssatz = 0", () => {
    expect(depositInterest(2400, null, new Date("2025-01-01"), new Date("2026-01-01"))).toBe(0);
  });

  it("kein Erhalt-Datum = 0", () => {
    expect(depositInterest(2400, 2, null, new Date("2026-01-01"))).toBe(0);
  });

  it("halbes Jahr ~ halber Zins", () => {
    const i = depositInterest(2400, 2, new Date("2025-01-01"), new Date("2025-07-02"));
    expect(i).toBeGreaterThan(23);
    expect(i).toBeLessThan(25);
  });

  it("Zinseszins: Zinsen erhöhen die Sicherheit (§ 551 Abs. 3 BGB, #129)", () => {
    // 2.400 € zu 2 % über 3 Jahre: 2400 · 1,02³ − 2400 = 146,90 (einfach wären 144)
    expect(depositInterest(2400, 2, new Date("2023-01-01"), new Date("2026-01-01"))).toBe(146.9);
    // 2 Jahre + halbes Jahr: Rest anteilig auf den aufgezinsten Betrag
    const i = depositInterest(2400, 2, new Date("2023-01-01"), new Date("2025-07-02"));
    expect(i).toBeGreaterThan(121);
    expect(i).toBeLessThan(122);
  });
});

describe("depositCap", () => {
  it("drei Kaltmieten", () => {
    expect(depositCap(733.33)).toBe(2199.99);
  });
});

describe("depositInstallments", () => {
  it("drei Raten, erste zu Vertragsbeginn, Rundungscent in die letzte", () => {
    const r = depositInstallments(1000, new Date("2026-04-15T00:00:00Z"));
    expect(r.map((x) => [x.no, x.amount, x.dueDate.toISOString().slice(0, 10)])).toEqual([
      [1, 333.33, "2026-04-15"],
      [2, 333.33, "2026-05-03"],
      [3, 333.34, "2026-06-03"],
    ]);
  });
  it("Jahreswechsel und Einmalzahlung", () => {
    expect(depositInstallments(900, new Date("2026-12-01T00:00:00Z"))[2].dueDate.toISOString().slice(0, 10)).toBe("2027-02-03");
    expect(depositInstallments(900, new Date("2026-12-01T00:00:00Z"), 1)).toEqual([{ no: 1, of: 1, amount: 900, dueDate: new Date("2026-12-01T00:00:00Z") }]);
  });
});

describe("depositSettlement", () => {
  it("Kaution + Zinsen − Abzüge − Einbehalt", () => {
    expect(depositSettlement(2400, 31.5, [
      { kind: "ABZUG", amount: "120.00" },
      { kind: "ABZUG", amount: 80 },
      { kind: "EINBEHALT", amount: 300 },
    ])).toEqual({ total: 2431.5, deducted: 200, retained: 300, payout: 1931.5 });
  });
  it("Abzüge höher als Kaution → negative Auszahlung (Forderung)", () => {
    expect(depositSettlement(500, 0, [{ kind: "ABZUG", amount: 650 }]).payout).toBe(-150);
  });
});
