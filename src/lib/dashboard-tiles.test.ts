import { describe, expect, it } from "vitest";
import { DEFAULT_TILES, normalizeTiles } from "./dashboard-tiles";

describe("normalizeTiles", () => {
  it("Standard ohne gültige Auswahl", () => {
    expect(normalizeTiles(null)).toEqual(DEFAULT_TILES);
    expect(normalizeTiles("x")).toEqual(DEFAULT_TILES);
  });
  it("Reihenfolge bleibt, Unbekanntes und Doppeltes fällt weg", () => {
    expect(normalizeTiles(["tasks", "foo", "units", "tasks"])).toEqual(["tasks", "units"]);
  });
  it("leere Auswahl bleibt leer", () => {
    expect(normalizeTiles([])).toEqual([]);
  });
});
