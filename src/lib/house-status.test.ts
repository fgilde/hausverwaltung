import { describe, expect, it } from "vitest";
import { houseStatus, partOf } from "./house-status";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const m = (title: string, start: string, unitId: string | null = null, component: string | null = null, end?: string) => ({
  title, component, unitId, startDate: d(start), endDate: end ? d(end) : null,
});

describe("partOf", () => {
  it("erkennt Bauteile im Titel, eigene Angabe geht vor", () => {
    expect(partOf(m("Austausch Therme", "2024-01-01"))).toBe("HEIZUNG");
    expect(partOf(m("Neue Wohnungstür", "2024-01-01"))).toBe("TUEREN");
    expect(partOf(m("Gästebad renoviert", "2024-01-01"))).toBe("BAD");
    expect(partOf(m("Rechnung Baden GmbH", "2024-01-01"))).toBeNull();
    expect(partOf(m("Austausch", "2024-01-01", null, "Fenster Hof"))).toBe("FENSTER");
    expect(partOf(m("Therme", "2024-01-01", null, "Zaun"))).toBe("Zaun");
  });
});

describe("houseStatus", () => {
  it("jüngste Maßnahme je Bauteil und Wohnung, Geplantes zählt nicht", () => {
    const r = houseStatus(
      [m("Therme alt", "2015-01-01", "a"), m("Therme neu", "2024-01-01", "a", null, "2024-02-01"), m("Therme", "2020-01-01", "b"), m("Dach neu", "2030-01-01"), m("Dach geflickt", "2019-01-01")],
      d("2026-01-01"),
    );
    expect(r.map((x) => [x.part, x.measure.title, x.date.getUTCFullYear()])).toEqual([["HEIZUNG", "Therme neu", 2024], ["HEIZUNG", "Therme", 2020], ["DACH", "Dach geflickt", 2019]]);
  });
});
