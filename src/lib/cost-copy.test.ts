import { describe, expect, it } from "vitest";
import { missingFromPrevYear } from "./cost-copy";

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
