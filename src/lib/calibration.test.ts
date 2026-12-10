import { describe, expect, it } from "vitest";
import { calibrationEnd } from "./calibration";

describe("Eichfrist aus Eichjahr (#162)", () => {
  it("endet am 31.12. des Ablaufjahres, Frist je Zählerart", () => {
    expect(calibrationEnd("WASSER_KALT", 2026)).toBe("2032-12-31");
    expect(calibrationEnd("WASSER_WARM", 2026)).toBe("2031-12-31");
    expect(calibrationEnd("WAERME", 2024)).toBe("2029-12-31");
  });
  it("unbekannte Art oder unplausibles Jahr: kein Vorschlag", () => {
    expect(calibrationEnd("HKV", 2026)).toBeNull();
    expect(calibrationEnd("WASSER_KALT", 26)).toBeNull();
    expect(calibrationEnd("WASSER_KALT", NaN)).toBeNull();
  });
});
