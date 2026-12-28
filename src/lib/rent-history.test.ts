import { describe, expect, it } from "vitest";
import { residentialUnit, keepStartRent } from "./rent-history";

describe("rent history helpers", () => {
  it("residential units get the warning for free adjustments", () => {
    expect(["GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"].some(residentialUnit)).toBe(false);
    expect(residentialUnit("WOHNUNG")).toBe(true);
    expect(residentialUnit("ZIMMER")).toBe(true);
  });
  it("keeps a recorded start rent, otherwise takes the rent before the first adjustment", () => {
    expect(keepStartRent({ rentCold: 600, rentColdStart: 500 })).toBe(500);
    expect(keepStartRent({ rentCold: 600, rentColdStart: null })).toBe(600);
  });
});
