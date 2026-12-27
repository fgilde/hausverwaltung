import { describe, expect, it } from "vitest";
import { mergeParts, ruleNumber, splitFits, splitRest } from "@/lib/cost-split";

describe("Aufteilung", () => {
  it("rechnet den Rest auf den Cent", () => {
    expect(splitRest(100.3, [100.1])).toBe(0.2);
    expect(splitRest(-50, [-20])).toBe(-30);
  });
  it("geht nur genau auf", () => {
    expect(splitFits(120, [100, 20])).toBe(true);
    expect(splitFits(0.3, [0.1, 0.2])).toBe(true);
    expect(splitFits(120, [100, 19.99])).toBe(false);
  });
  it("fasst gleiche Ziele zusammen", () => {
    expect(mergeParts([{ k: "a", amount: 1.1 }, { k: "b", amount: 5 }, { k: "a", amount: 2.2 }], (x) => x.k)).toEqual([{ k: "a", amount: 3.3 }, { k: "b", amount: 5 }]);
  });
  it("findet die Vertragsnummer, die Buchungen unterscheidet", () => {
    expect(ruleNumber("Vertrag 111222333 Rechnung 987654", ["Vertrag 111222333 Rechnung 555666", "Vertrag 444555666"])).toBe("111222333");
    expect(ruleNumber("Vertrag 111222333", ["Vertrag 111222333"])).toBe("");
    expect(ruleNumber(null, ["1234567"])).toBe("");
  });
});
