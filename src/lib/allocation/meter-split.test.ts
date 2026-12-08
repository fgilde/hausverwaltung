import { describe, it, expect } from "vitest";
import { leaseReadingShares } from "./meter-split";
import { buildStatement, type UnitInput } from "./statement";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const r = (date: string, value: number) => ({ date: d(date), value });
const A = { id: "A", from: d("2026-01-01"), to: d("2026-06-30") };
const B = { id: "B", from: d("2026-07-01"), to: d("2026-12-31") };

describe("leaseReadingShares (#145)", () => {
  it("Zwischenablesung beim Mieterwechsel teilt den Verbrauch", () => {
    const m = { type: "WAERME", readings: [r("2026-01-01", 100), r("2026-06-30", 180), r("2026-12-31", 200)] };
    const s = leaseReadingShares([m], [A, B])!;
    expect(s.A).toBeCloseTo(0.8);
    expect(s.B).toBeCloseTo(0.2);
  });

  it("ohne Ablesung am Wechsel: null (Zeitanteil wie bisher)", () => {
    const m = { type: "WAERME", readings: [r("2026-01-01", 100), r("2026-12-31", 200)] };
    expect(leaseReadingShares([m], [A, B])).toBeNull();
  });

  it("Ablesung bis 7 Tage neben dem Wechsel zählt, weiter weg nicht", () => {
    const near = { type: "WAERME", readings: [r("2026-01-01", 0), r("2026-07-05", 60), r("2026-12-31", 100)] };
    expect(leaseReadingShares([near], [A, B])!.A).toBeCloseTo(0.6);
    const far = { type: "WAERME", readings: [r("2026-01-01", 0), r("2026-07-20", 60), r("2026-12-31", 100)] };
    expect(leaseReadingShares([far], [A, B])).toBeNull();
  });

  it("Leerstand zwischen den Mietern trägt keiner der beiden", () => {
    const C = { id: "C", from: d("2026-10-01"), to: d("2026-12-31") };
    const m = { type: "WAERME", readings: [r("2026-01-01", 0), r("2026-06-30", 50), r("2026-09-30", 70), r("2026-12-31", 100)] };
    const s = leaseReadingShares([m], [A, C])!;
    expect(s.A).toBeCloseTo(0.5);
    expect(s.C).toBeCloseTo(0.3);
  });

  it("Zählerwechsel am Tag des Mieterwechsels: alter Zähler Mieter A, neuer Mieter B", () => {
    const old = { type: "WAERME", readings: [r("2026-01-01", 100), r("2026-06-30", 160)] };
    const neu = { type: "WAERME", readings: [r("2026-06-30", 0), r("2026-12-31", 40)] };
    const s = leaseReadingShares([old, neu], [A, B])!;
    expect(s.A).toBeCloseTo(0.6);
    expect(s.B).toBeCloseTo(0.4);
  });

  it("ein ganzjähriges Mietverhältnis ohne Wechsel: null", () => {
    const m = { type: "WAERME", readings: [r("2026-01-01", 0), r("2026-06-30", 10), r("2026-12-31", 20)] };
    expect(leaseReadingShares([m], [{ id: "A", from: d("2026-01-01"), to: d("2026-12-31") }])).toBeNull();
  });

  it("Wärme und Warmwasser getrennt, gewichtet nach Verbrauchsanteil", () => {
    const heat = { type: "WAERME", readings: [r("2026-01-01", 0), r("2026-06-30", 300), r("2026-12-31", 300)] };
    const ww = { type: "WASSER_WARM", readings: [r("2026-01-01", 0), r("2026-06-30", 0), r("2026-12-31", 100)] };
    const s = leaseReadingShares([heat, ww], [A, B])!;
    expect(s.A).toBeCloseTo(0.75);
    expect(s.B).toBeCloseTo(0.25);
  });
});

describe("buildStatement mit Zwischenablesung (#145)", () => {
  const unit = (o: Partial<UnitInput> = {}): UnitInput => ({
    id: "u1", label: "W1", area: 50, persons: 1, consumption: 100,
    leases: [{ id: "A", monthsActive: 6, prepayment: 0 }, { id: "B", monthsActive: 6, prepayment: 0 }], ...o,
  });
  const other: UnitInput = { id: "u2", label: "W2", area: 50, persons: 1, consumption: 100, leases: [{ id: "C", monthsActive: 12, prepayment: 0 }] };
  const heating = { id: "h", amount: 1000, method: "CONSUMPTION" as const, umlagefaehig: true, heating: true, consumptionShare: 1 };

  it("Verbrauchskosten nach Ablesung statt Zeitanteil", () => {
    const { lines } = buildStatement([unit({ readingShares: { "": { A: 0.8, B: 0.2 } } }), other], [heating]);
    const a = lines.find((l) => l.leaseId === "A")!;
    const b = lines.find((l) => l.leaseId === "B")!;
    expect(a.allocated).toBe(400);
    expect(b.allocated).toBe(100);
    expect(a.items.find((i) => i.part === "consumption")!.apportion).toBe("reading");
  });

  it("ohne Ablesung weiter hälftig nach Zeitanteil", () => {
    const { lines } = buildStatement([unit(), other], [heating]);
    expect(lines.find((l) => l.leaseId === "A")!.allocated).toBe(250);
    expect(lines.find((l) => l.leaseId === "A")!.items.find((i) => i.part === "consumption")!.apportion).toBe("consumption");
  });

  it("Wasser nach Verbrauch nutzt die Wasserzähler (meterGroup)", () => {
    const water = { id: "w", amount: 300, method: "CONSUMPTION" as const, umlagefaehig: true, meterGroup: "water" };
    const u1 = unit({ consumptionBy: { water: 20 }, readingShares: { water: { A: 0.5, B: 0.5 } } });
    const u2 = { ...other, consumptionBy: { water: 40 } };
    const { lines } = buildStatement([u1, u2], [water]);
    expect(lines.find((l) => l.leaseId === "C")!.allocated).toBe(200);
    expect(lines.find((l) => l.leaseId === "A")!.allocated).toBe(50);
  });
});
