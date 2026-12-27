import { expect, it } from "vitest";
import { groupOpenItems } from "./open-items";

it("je Vertrag und Monat, größte Summe zuerst, gleiche Differenzen erkannt", () => {
  const g = groupOpenItems([
    { key: "a", month: "2026-02", type: "NEBENKOSTEN", open: 10 },
    { key: "a", month: "2026-01", type: "NEBENKOSTEN", open: 10 },
    { key: "b", month: "2026-10", type: "MIETE", open: 600 },
    { key: "b", month: "2026-10", type: "NEBENKOSTEN", open: 120 },
    { key: "b", month: "2026-11", type: "SONSTIGES", open: 5 },
  ]);
  expect(g.map((x) => [x.key, x.sum, x.each, x.months.length])).toEqual([["b", 725, null, 2], ["a", 20, 10, 2]]);
  expect(g[0].months[0]).toEqual({ month: "2026-10", rent: 600, nk: 120, other: 0, sum: 720 });
});
