import { describe, expect, it } from "vitest";
import { exceedsCap, lettingOptions } from "./new-letting";

const perM2 = { low: 7.29, mid: 9.43, high: 11.57 };

describe("Neuvermietung", () => {
  it("Spanne laut Mietspiegel als Monatsmiete", () => {
    const o = lettingOptions({ area: 60, prevRent: 500, perM2, brake: false, exemption: null });
    expect(o.span).toEqual({ low: 437.4, mid: 565.8, high: 694.2 });
    expect(o.cap).toBeNull();
  });

  it("Mietpreisbremse: Mittelwert + 10 %, abgerundet", () => {
    const o = lettingOptions({ area: 60, prevRent: 500, perM2, brake: true, exemption: null });
    // 9,43 × 1,1 × 60 = 622,38
    expect(o.brakeCap).toBe(622.38);
    expect(o.cap).toBe(622.38);
    expect(o.capFromPrev).toBe(false);
    expect(exceedsCap(622.38, o)).toBe(false);
    expect(exceedsCap(622.4, o)).toBe(true);
  });

  it("höhere Vormiete darf bleiben (§ 556e)", () => {
    const o = lettingOptions({ area: 60, prevRent: 700, perM2, brake: true, exemption: null });
    expect(o.cap).toBe(700);
    expect(o.capFromPrev).toBe(true);
  });

  it("Ausnahme Modernisierung/Neubau: keine Obergrenze", () => {
    const o = lettingOptions({ area: 60, prevRent: 500, perM2, brake: true, exemption: "NEUBAU" });
    expect(o.cap).toBeNull();
    expect(o.capUnknown).toBe(false);
  });

  it("Bremse ohne Mietspiegel: Grenze unbekannt", () => {
    const o = lettingOptions({ area: 60, prevRent: 500, perM2: null, brake: true, exemption: null });
    expect(o.span).toBeNull();
    expect(o.cap).toBeNull();
    expect(o.capUnknown).toBe(true);
  });
});
