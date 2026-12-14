import { describe, expect, it } from "vitest";
import { deductibleAmount } from "./cost-tax";

describe("Anlage V: abziehbarer Anteil (#205)", () => {
  it("ohne Angabe voller Betrag, sonst der hinterlegte Anteil (auch 0)", () => {
    expect(deductibleAmount({ amount: 66028.08, taxDeductible: null })).toBe(66028.08);
    expect(deductibleAmount({ amount: 66028.08, taxDeductible: 18400.5 })).toBe(18400.5);
    expect(deductibleAmount({ amount: 500, taxDeductible: 0 })).toBe(0);
  });
});
