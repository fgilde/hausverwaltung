import { describe, expect, it, vi } from "vitest";
import { amountDeviation, findRule, ruleMatches, type ExpenseRuleLike } from "./expense-rules";

vi.mock("server-only", () => ({}));

const rule = (o: Partial<ExpenseRuleLike> & { id: string }): ExpenseRuleLike => ({
  matchIban: null, matchName: null, matchText: null, expectedAmount: null, active: true, ...o,
});
const out = (o: Partial<Parameters<typeof ruleMatches>[1]> = {}) => ({
  amount: 180, direction: "AUSGANG", counterparty: "Stadtwerke Mösingen GmbH", counterpartyIban: "DE89 3704 0044 0532 0130 00",
  reference: "Abschlag Vertragskonto 4711 Degerstr. 56", ...o,
});

describe("ruleMatches", () => {
  it("IBAN ohne Leerzeichen, Name und Text unabhängig von Umlauten und Groß-/Kleinschreibung", () => {
    expect(ruleMatches(rule({ id: "a", matchIban: "DE89370400440532013000" }), out())).toBe(true);
    expect(ruleMatches(rule({ id: "a", matchName: "stadtwerke moesingen" }), out())).toBe(true);
    expect(ruleMatches(rule({ id: "a", matchText: "Vertragskonto 4711" }), out())).toBe(true);
  });
  it("alle angegebenen Merkmale müssen passen", () => {
    expect(ruleMatches(rule({ id: "a", matchName: "Stadtwerke", matchText: "4712" }), out())).toBe(false);
  });
  it("keine Regel ohne Merkmal, nicht für Eingänge, nicht wenn inaktiv", () => {
    expect(ruleMatches(rule({ id: "a" }), out())).toBe(false);
    expect(ruleMatches(rule({ id: "a", matchName: "Stadtwerke" }), out({ direction: "EINGANG" }))).toBe(false);
    expect(ruleMatches(rule({ id: "a", matchName: "Stadtwerke", active: false }), out())).toBe(false);
  });
});

describe("findRule", () => {
  it("spezifischste Regel gewinnt", () => {
    const rules = [rule({ id: "allg", matchName: "Stadtwerke" }), rule({ id: "wasser", matchName: "Stadtwerke", matchText: "4711" })];
    expect(findRule(rules, out())?.id).toBe("wasser");
    expect(findRule(rules, out({ reference: "Strom 0815" }))?.id).toBe("allg");
    expect(findRule(rules, out({ counterparty: "Versicherung AG", counterpartyIban: null }))).toBeNull();
  });
});

describe("amountDeviation", () => {
  it("Prozent vom erwarteten Betrag", () => {
    expect(amountDeviation(rule({ id: "a", expectedAmount: "150.00" }), 180)).toBe(20);
    expect(amountDeviation(rule({ id: "a" }), 180)).toBeNull();
  });
});
