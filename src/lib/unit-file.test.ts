import { describe, expect, it } from "vitest";
import {
  energyCertStatus,
  measureTotal,
  parseFeatures,
  spreadPerYear,
  timeline,
} from "./unit-file";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("parseFeatures", () => {
  it("liest und prüft Merkmale, leere entfallen", () => {
    const fd: Record<string, string> = {
      "f.bathWindow": "1",
      "f.shower": "0",
      "f.bathYear": "2019",
      "f.flooring": "PARKETT",
      "f.energyValue": "112,5",
      "f.energyValidUntil": "2030-05-31",
      "f.kitchenYear": "",
    };
    expect(parseFeatures((k) => fd[k] ?? null)).toEqual({
      bathWindow: true,
      shower: false,
      bathYear: 2019,
      flooring: "PARKETT",
      energyValue: 112.5,
      energyValidUntil: "2030-05-31",
    });
  });
  it("lehnt ungültige Werte ab", () => {
    expect(
      parseFeatures((k) => (k === "f.bathYear" ? "1700" : null)),
    ).toHaveProperty("error");
    expect(
      parseFeatures((k) => (k === "f.flooring" ? "MARMOR" : null)),
    ).toHaveProperty("error");
  });
});

describe("Energieausweis", () => {
  it("fehlt, abgelaufen, ok", () => {
    expect(energyCertStatus({}, d("2026-01-01"))).toBe("MISSING");
    expect(
      energyCertStatus(
        {
          energyType: "VERBRAUCH",
          energyValue: 100,
          energyValidUntil: "2025-12-31",
        },
        d("2026-01-01"),
      ),
    ).toBe("EXPIRED");
    expect(
      energyCertStatus(
        { energyType: "BEDARF", energyValue: 0 },
        d("2026-01-01"),
      ),
    ).toBe("OK");
  });
});

describe("Maßnahmen", () => {
  const ms = [
    {
      kind: "RENOVIERUNG",
      startDate: d("2025-06-01"),
      costs: [{ amount: "1200.10" }, { amount: 300 }],
    },
    {
      kind: "MODERNISIERUNG",
      startDate: d("2025-09-01"),
      costs: [{ amount: 8000 }],
    },
    { kind: "RENOVIERUNG", startDate: d("2023-02-01"), costs: [] },
  ];
  it("Summe und Zeitleiste je Jahr und Art", () => {
    expect(measureTotal(ms[0])).toBe(1500.1);
    expect(timeline(ms)).toEqual([
      {
        year: 2025,
        total: 9500.1,
        byKind: { RENOVIERUNG: 1500.1, MODERNISIERUNG: 8000 },
        count: 2,
      },
      { year: 2023, total: 0, byKind: { RENOVIERUNG: 0 }, count: 1 },
    ]);
  });
  it("Verteilung § 82b EStDV", () => {
    expect(spreadPerYear(10000, 4)).toBe(2500);
    expect(spreadPerYear(10000, 1)).toBeNull();
    expect(spreadPerYear(10000, 6)).toBeNull();
  });
});

describe("Hausakte", () => {
  it("Energieausweis vom Haus, solange die Einheit keinen eigenen hat", async () => {
    const { withHouseFeatures } = await import("./unit-file");
    const house = { energyType: "VERBRAUCH", energyValue: 120, heating: "ETAGE" };
    expect(withHouseFeatures({ shower: true }, house)).toEqual({
      features: { shower: true, energyType: "VERBRAUCH", energyValue: 120 },
      inherited: ["energy"],
    });
    expect(withHouseFeatures({ energyClass: "C" }, house)).toEqual({ features: { energyClass: "C" }, inherited: [] });
    expect(withHouseFeatures({}, { heating: "ETAGE" })).toEqual({ features: {}, inherited: [] });
  });

  it("Gebäude: eigener Energieausweis bzw. eigene Technik, sonst je Gruppe die Angabe des Objekts", async () => {
    const { buildingFeatures, withHouseFeatures } = await import("./unit-file");
    const property = { energyType: "BEDARF", energyValue: 90, heating: "ZENTRAL" };
    expect(buildingFeatures({ energyType: "VERBRAUCH", energyValue: 140 }, property)).toEqual({
      features: { energyType: "VERBRAUCH", energyValue: 140, heating: "ZENTRAL" },
      inherited: ["technics"],
    });
    expect(buildingFeatures({}, property)).toEqual({ features: property, inherited: ["technics", "energy"] });
    // Wohnung in Haus 2 erbt den Ausweis von Haus 2, nicht vom Objekt
    const house = buildingFeatures({ energyType: "VERBRAUCH", energyValue: 140 }, property).features;
    expect(withHouseFeatures({}, house).features).toMatchObject({ energyType: "VERBRAUCH", energyValue: 140 });
  });
});
