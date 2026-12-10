import { describe, it, expect } from "vitest";
import { checkAllocations, planAllocation, splitForCharge } from "./payment-edit";

// Zuordnung einer Buchung zu mehreren Sollstellungen (#106)
describe("checkAllocations", () => {
  it("akzeptiert Teilbeträge bis zum Betrag laut Bank", () => {
    expect(checkAllocations([{ chargeId: "a", amount: 650 }, { chargeId: "b", amount: 150 }], 800)).toBeNull();
    expect(checkAllocations([{ chargeId: "a", amount: 650 }], 800)).toBeNull();
    expect(checkAllocations([], 800)).toBeNull();
    expect(checkAllocations([{ chargeId: "a", amount: 0.1 }, { chargeId: "b", amount: 0.2 }], 0.3)).toBeNull(); // Rundung
  });
  it("lehnt zu hohe Summe, doppelte Sollstellung und Beträge ≤ 0 ab", () => {
    expect(checkAllocations([{ chargeId: "a", amount: 650 }, { chargeId: "b", amount: 150.01 }], 800)).toMatch(/übersteigen/);
    expect(checkAllocations([{ chargeId: "a", amount: 100 }, { chargeId: "a", amount: 100 }], 800)).toMatch(/doppelt/);
    expect(checkAllocations([{ chargeId: "a", amount: 0 }], 800)).toMatch(/größer/);
    expect(checkAllocations([{ chargeId: "a", amount: -5 }], 800)).toMatch(/größer/);
    expect(checkAllocations([{ chargeId: "a", amount: NaN }], 800)).toMatch(/größer/);
    expect(checkAllocations([{ chargeId: "", amount: 5 }], 800)).toMatch(/wählen/);
  });
});

describe("planAllocation", () => {
  it("unzugeordnete Buchung auf zwei Sollstellungen: Original + eine Teilbuchung", () => {
    const plan = planAllocation([{ id: "p", chargeId: null }], [{ chargeId: "a", amount: 650 }, { chargeId: "b", amount: 150 }]);
    expect(plan).toEqual({ update: [{ id: "p", want: { chargeId: "a", amount: 650 } }], create: [{ chargeId: "b", amount: 150 }], remove: [] });
  });
  it("behält Teilbuchungen mit gleicher Sollstellung, löscht überzählige", () => {
    const rows = [{ id: "p", chargeId: "a" }, { id: "s1", chargeId: "b" }, { id: "s2", chargeId: "c" }];
    const plan = planAllocation(rows, [{ chargeId: "a", amount: 500 }, { chargeId: "b", amount: 300 }]);
    expect(plan.update).toEqual([{ id: "p", want: { chargeId: "a", amount: 500 } }, { id: "s1", want: { chargeId: "b", amount: 300 } }]);
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual(["s2"]);
  });
  it("Original bleibt immer erhalten, auch wenn nur Teilbuchungen passen", () => {
    const rows = [{ id: "p", chargeId: "x" }, { id: "s1", chargeId: "b" }];
    const plan = planAllocation(rows, [{ chargeId: "b", amount: 800 }]);
    expect(plan.update).toEqual([{ id: "p", want: { chargeId: "b", amount: 800 } }]);
    expect(plan.remove).toEqual(["s1"]);
  });
  it("Zuordnung lösen: alles zurück auf das Original", () => {
    const rows = [{ id: "p", chargeId: "a" }, { id: "s1", chargeId: "b" }];
    const plan = planAllocation(rows, [{ chargeId: null, amount: 800 }]);
    expect(plan.update).toEqual([{ id: "p", want: { chargeId: null, amount: 800 } }]);
    expect(plan.remove).toEqual(["s1"]);
  });
});

describe("splitForCharge (Zuordnung aus der Sollstellung)", () => {
  it("größere Buchung: offener Betrag an die Sollstellung, Rest bleibt frei", () => {
    expect(splitForCharge(800, 650)).toEqual({ assigned: 650, rest: 150 });
    expect(splitForCharge(800.1, 650.05)).toEqual({ assigned: 650.05, rest: 150.05 });
  });
  it("Buchung kleiner oder gleich dem offenen Betrag: ganz zuordnen", () => {
    expect(splitForCharge(650, 650)).toEqual({ assigned: 650, rest: 0 });
    expect(splitForCharge(300, 650)).toEqual({ assigned: 300, rest: 0 });
  });
  it("bereits bezahlte Sollstellung: nichts zuzuordnen", () => {
    expect(splitForCharge(800, 0)).toEqual({ assigned: 0, rest: 800 });
    expect(splitForCharge(800, -20)).toEqual({ assigned: 0, rest: 800 });
  });
});
