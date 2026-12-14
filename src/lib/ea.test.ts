import { describe, expect, it } from "vitest";
import { buildEa, costDate, type EaCost, type EaPayment } from "./ea";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const pay = (id: string, date: string, amount: number, chargeType = "MIETE", direction: "EINGANG" | "AUSGANG" = "EINGANG"): EaPayment =>
  ({ id, date: d(date), amount, direction, chargeType, text: id });
const cost = (id: string, o: Partial<EaCost>): EaCost =>
  ({ id, year: 2026, amount: 100, paymentDate: null, serviceStart: null, account: "type:SONSTIGE", accountLabel: "Sonstige", sortKey: "1Sonstige", text: "", ...o });
const kind = (k: string) => ({ MIETE: "Miete", NEBENKOSTEN: "Umlagen", SONSTIGES: "Sonstige Einnahmen", HAUSGELD: "Hausgeld" })[k] ?? k;

describe("Einnahmen-Ausgaben-Übersicht (#202)", () => {
  it("Datum einer Kostenposition: Zahlung, sonst Leistungsbeginn, sonst 31.12.", () => {
    expect(costDate({ paymentDate: d("2026-03-05"), serviceStart: d("2026-01-01"), year: 2026 })).toEqual(d("2026-03-05"));
    expect(costDate({ paymentDate: null, serviceStart: d("2025-05-01"), year: 2026 })).toEqual(d("2025-05-01"));
    expect(costDate({ paymentDate: null, serviceStart: null, year: 2026 })).toEqual(d("2026-12-31"));
  });

  it("Einnahmen ohne Kaution, Erstattungen mindern, nur das Jahr", () => {
    const ea = buildEa({
      year: 2026, incomeLabel: kind, costs: [],
      payments: [pay("p1", "2026-01-03", 780), pay("p2", "2026-01-03", 210, "NEBENKOSTEN"), pay("k", "2026-01-03", 2340, "KAUTION"),
        pay("r", "2026-06-30", 50, "NEBENKOSTEN", "AUSGANG"), pay("alt", "2025-12-30", 780)],
    });
    expect(ea.income.map((s) => [s.label, s.amount, s.count])).toEqual([["Miete", 780, 1], ["Umlagen", 160, 2]]);
    expect(ea.incomeTotal).toBe(940);
    expect(ea.rows.map((r) => r.id)).toEqual(["p1", "p2", "r"]);
  });

  it("Ausgaben je Konto, eigene Konten zuerst, Ergebnis", () => {
    const ea = buildEa({
      year: 2026, incomeLabel: kind,
      payments: [pay("p1", "2026-02-01", 1000)],
      costs: [
        cost("c1", { amount: 120, paymentDate: d("2026-02-10"), account: "acc:a", accountLabel: "4080 Allgemeinstrom", sortKey: "0000004080Allgemeinstrom" }),
        cost("c2", { amount: 80, paymentDate: d("2026-03-10"), account: "acc:a", accountLabel: "4080 Allgemeinstrom", sortKey: "0000004080Allgemeinstrom" }),
        cost("c3", { amount: 300, account: "type:GRUNDSTEUER", accountLabel: "Grundsteuer", sortKey: "1Grundsteuer" }),
        cost("c4", { amount: 999, year: 2025 }),
      ],
    });
    expect(ea.expenses.map((s) => [s.label, s.amount, s.count])).toEqual([["4080 Allgemeinstrom", 200, 2], ["Grundsteuer", 300, 1]]);
    expect(ea.expenseTotal).toBe(500);
    expect(ea.result).toBe(500);
    expect(ea.rows.at(-1)).toMatchObject({ id: "c3", date: d("2026-12-31"), kind: "OUT" });
  });

  it("Einzelbuchungen (#204): jede Buchung mit eigenem Datum, nur die des Jahres", () => {
    const ea = buildEa({
      year: 2026, incomeLabel: kind, payments: [],
      costs: [cost("c1", {
        year: 2025, amount: 51, account: "acc:a", accountLabel: "4080 Allgemeinstrom", sortKey: "0", text: "Konto 4080",
        bookings: [
          { id: "b1", date: d("2025-12-08"), amount: 13, text: "Abschlag 12/25" },
          { id: "b2", date: d("2026-01-08"), amount: 13, text: "Abschlag 01/26" },
          { id: "b3", date: d("2026-02-08"), amount: 30, text: null },
          { id: "b4", date: d("2026-03-01"), amount: -5, text: "Gutschrift" },
        ],
      })],
    });
    expect(ea.expenses).toEqual([{ group: "acc:a", label: "4080 Allgemeinstrom", kind: "OUT", amount: 38, count: 3 }]);
    expect(ea.rows.map((r) => [r.id, r.text])).toEqual([["b2", "Abschlag 01/26"], ["b3", "Konto 4080"], ["b4", "Gutschrift"]]);
  });
});

