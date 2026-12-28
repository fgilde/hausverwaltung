import { describe, expect, it } from "vitest";
import { missingFromPrevYear, prevYearByCost } from "./cost-copy";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const cost = (x: object) =>
  ({ type: "MUELL", accountId: null, subcommunityId: null, buildingId: null, unitTypes: [], unitShares: [], amount: 100, note: null, externalProvider: null, serviceStart: null, serviceEnd: null, ...x }) as never;

describe("Positionen aus dem Vorjahr (#290)", () => {
  it("übernimmt nur Fehlendes, mit Betrag 0", () => {
    const r = missingFromPrevYear([cost({}), cost({ type: "VERSICHERUNG", note: "Gebäude" }), cost({ type: "VERSICHERUNG", note: "Haftpflicht" })], [cost({}), cost({ type: "VERSICHERUNG" })]);
    expect(r.map((x) => [x.type, x.note, x.amount])).toEqual([["VERSICHERUNG", "Haftpflicht", 0]]);
  });

  it("verschiebt den Leistungszeitraum um ein Jahr, Monatsende bleibt Monatsende", () => {
    const [r] = missingFromPrevYear([cost({ serviceStart: d("2027-03-01"), serviceEnd: d("2027-02-28") })], []);
    expect([r.serviceStart, r.serviceEnd]).toEqual([d("2028-03-01"), d("2028-02-29")]);
  });

  it("behält Anteile, aber keine Euro-Beträge der alten Rechnung und keine Notiz einer alten Zahlung", () => {
    const [a, b] = missingFromPrevYear([
      cost({ method: "CUSTOM", unitShares: [{ unitId: "u1", value: 1 }, { unitId: "u2", value: 2 }] }),
      cost({ type: "HEIZUNG", method: "CUSTOM", note: "Messdienst · 2025-03-05", unitShares: [{ unitId: "u1", value: 40 }, { unitId: "u2", value: 60 }] }),
    ], []);
    expect(a.unitShares?.create).toEqual([{ unitId: "u1", value: 1 }, { unitId: "u2", value: 2 }]);
    expect(b.unitShares).toBeUndefined();
    expect(b.note).toBeNull();
  });
});

describe("Vorjahr je Position (#325)", () => {
  const c = (id: string, x: object = {}) => ({ id, type: "MUELL", accountId: null, subcommunityId: null, buildingId: null, unitTypes: [], note: null, amount: 100, ...x });
  it("jede Position bekommt ihr Gegenstück, gleiche der Reihe nach, Notiz zuerst", () => {
    const prev = [c("p1", { amount: 250, note: "Abschlag · 2025-02-15" }), c("p2", { amount: 260, note: "Abschlag · 2025-05-15" }),
      c("p3", { type: "VERSICHERUNG", note: "Gebäude", amount: 900 }), c("p4", { type: "VERSICHERUNG", note: "Haftpflicht", amount: 120 })];
    const cur = [c("c1", { note: "Abschlag · 2026-02-15" }), c("c2", { note: "Abschlag · 2026-05-15" }), c("c3", { note: "Abschlag · 2026-08-15" }),
      c("c4", { type: "VERSICHERUNG", note: "Haftpflicht" }), c("c5", { type: "VERSICHERUNG", note: "Gebäude" }), c("c6", { type: "WASSER" })];
    const r = prevYearByCost(cur, prev);
    expect(["c1", "c2", "c3", "c4", "c5", "c6"].map((id) => r.get(id))).toEqual([250, 260, null, 120, 900, null]);
  });
  it("ohne passende Notiz das nächste freie Gegenstück gleicher Art", () => {
    const r = prevYearByCost([c("c1", { note: "neu" })], [c("p1", { note: "alt", amount: 80 })]);
    expect(r.get("c1")).toBe(80);
  });
});

