import { describe, it, expect } from "vitest";
import { costScopeUnitIds } from "./cost-scope";
import { buildStatement } from "./statement";
import { buildWegStatement, type WegUnit } from "./weg";

// Objekt mit Haupthaus (3 Wohnungen, Zentralheizung, Allgemeinstrom) und Nebenhaus (1 Einheit, eigene Therme)
const units = [
  { id: "eg", buildingId: "haupt", type: "WOHNUNG", subcommunityId: null },
  { id: "og", buildingId: "haupt", type: "WOHNUNG", subcommunityId: null },
  { id: "dg", buildingId: "haupt", type: "WOHNUNG", subcommunityId: null },
  { id: "neben", buildingId: "neben", type: "WOHNUNG", subcommunityId: null },
  { id: "garage", buildingId: "neben", type: "STELLPLATZ", subcommunityId: null },
];

describe("costScopeUnitIds – Verteilerkreis einer Kostenposition", () => {
  it("ohne Einschränkung alle Einheiten (undefined)", () => {
    expect(costScopeUnitIds(units, {})).toBeUndefined();
    expect(costScopeUnitIds(units, { buildingId: null, subcommunityId: null, unitTypes: [] })).toBeUndefined();
  });

  it("Gebäude: nur dessen Einheiten", () => {
    expect(costScopeUnitIds(units, { buildingId: "haupt" })).toEqual(["eg", "og", "dg"]);
    expect(costScopeUnitIds(units, { buildingId: "neben" })).toEqual(["neben", "garage"]);
  });

  it("Gebäude und Einheitstyp zusammen (Schnittmenge)", () => {
    expect(costScopeUnitIds(units, { buildingId: "neben", unitTypes: ["WOHNUNG"] })).toEqual(["neben"]);
  });

  it("Untergemeinschaft und Einheitstyp wie bisher", () => {
    const sub = units.map((u) => ({ ...u, subcommunityId: u.buildingId === "haupt" ? "A" : null }));
    expect(costScopeUnitIds(sub, { subcommunityId: "A" })).toEqual(["eg", "og", "dg"]);
    expect(costScopeUnitIds(units, { unitTypes: ["STELLPLATZ"] })).toEqual(["garage"]);
  });

  it("unbekanntes Gebäude: keine Einheit (Position wird nicht umgelegt)", () => {
    expect(costScopeUnitIds(units, { buildingId: "fremd" })).toEqual([]);
  });
});

describe("Betriebskostenabrechnung mit Gebäude", () => {
  const fy = (id: string) => [{ id, monthsActive: 12, prepayment: 0 }];
  const flats = [
    { id: "eg", label: "EG", area: 60, persons: 1, consumption: 30, leases: fy("l1") },
    { id: "og", label: "1.OG", area: 60, persons: 1, consumption: 40, leases: fy("l2") },
    { id: "dg", label: "DG", area: 40, persons: 1, consumption: 30, leases: fy("l3") },
    // Nebenhaus: eigene Therme, kein Zähler der Zentralheizung
    { id: "neben", label: "Nebenhaus", area: 40, persons: 1, consumption: 0, leases: fy("l4") },
  ];
  const scope = (buildingId: string) => costScopeUnitIds(units, { buildingId });

  it("Zentralheizung nur des Haupthauses: Nebenhaus trägt weder Grund- noch Verbrauchskosten", () => {
    const { lines } = buildStatement(flats, [
      { id: "heiz", amount: 1000, method: "CONSUMPTION", umlagefaehig: true, heating: true, unitIds: scope("haupt") },
    ]);
    const by = Object.fromEntries(lines.map((l) => [l.unitId, l.allocated]));
    expect(by.neben).toBe(0);
    expect(by.eg + by.og + by.dg).toBe(1000);
  });

  it("ohne Gebäude trägt das Nebenhaus die Grundkosten nach Fläche mit (bisheriges Verhalten)", () => {
    const { lines } = buildStatement(flats, [{ id: "heiz", amount: 1000, method: "CONSUMPTION", umlagefaehig: true, heating: true }]);
    const neben = lines.find((l) => l.unitId === "neben")!.allocated;
    expect(neben).toBe(60); // 30 % Grundkosten = 300 €, davon 40/200 m²
  });

  it("Allgemeinstrom nach Fläche nur auf das Haupthaus, Grundsteuer weiter auf alle", () => {
    const { lines } = buildStatement(flats, [
      { id: "strom", amount: 320, method: "AREA", umlagefaehig: true, unitIds: scope("haupt") },
      { id: "gst", amount: 200, method: "AREA", umlagefaehig: true },
    ]);
    const by = Object.fromEntries(lines.map((l) => [l.unitId, l.allocated]));
    expect(by).toEqual({ eg: 120 + 60, og: 120 + 60, dg: 80 + 40, neben: 0 + 40 });
  });
});

describe("WEG-Abrechnung mit Gebäude", () => {
  const weg: WegUnit[] = [
    { id: "we1", label: "WE1", area: 100, mea: 300, subcommunityId: null, buildingId: "haupt" },
    { id: "we2", label: "WE2", area: 100, mea: 300, subcommunityId: null, buildingId: "haupt" },
    { id: "we3", label: "WE3", area: 100, mea: 400, subcommunityId: null, buildingId: "neben" },
  ];
  const owners = weg.map((u) => ({ id: `o-${u.id}`, unitId: u.id, share: 1000 }));

  it("Kosten eines Gebäudes nur auf dessen Einheiten, Nenner = MEA dieses Gebäudes", () => {
    const r = buildWegStatement(weg, owners, [{ id: "dach", amount: 6000, method: "MEA", subcommunityId: null, buildingId: "haupt" }], []);
    const by = Object.fromEntries(r.owners.map((o) => [o.unitId, o.allocated]));
    expect(by).toEqual({ we1: 3000, we2: 3000, we3: 0 });
  });
});
