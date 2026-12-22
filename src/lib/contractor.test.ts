import { describe, expect, it } from "vitest";
import { bankTerms, matchesTerms, paymentBalance } from "./contractor";

describe("Handwerker-Buchungen", () => {
  it("Begriffe kommagetrennt, ohne Dubletten und zu kurze", () => {
    expect(bankTerms(" Musterbau, K&M ,Musterbau, ab")).toEqual(["Musterbau", "K&M"]);
    expect(bankTerms(null)).toEqual([]);
  });
  it("findet den Begriff in Gegenpartei, Notiz oder Verwendungszweck", () => {
    const p = { counterparty: null, note: "Gegenpartei: A UND B MUSTERBAU GMBH", reference: "RG 2026" };
    expect(matchesTerms(p, ["musterbau"])).toBe(true);
    expect(matchesTerms(p, ["Backes"])).toBe(false);
    expect(matchesTerms({ counterparty: "Fa.Musterbau", note: null, reference: null }, ["MUSTERBAU"])).toBe(true);
  });
  it("Saldo: Ausgaben minus Erstattungen", () => {
    expect(paymentBalance([{ amount: 1244.7, direction: "AUSGANG" }, { amount: 1244.7, direction: "EINGANG" }, { amount: 10.05, direction: "AUSGANG" }])).toBe(10.05);
  });
});
