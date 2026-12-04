import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { meterConsumption } = await import("./statements");

const r = (date: string, value: number) => ({ date: new Date(date), value });

describe("meterConsumption bei Zählerwechsel (#141)", () => {
  it("ganzes Jahr, ein Zähler: Differenz", () => {
    expect(meterConsumption([{ type: "WAERME", readings: [r("2026-01-01", 100), r("2026-12-31", 210)] }])).toBeCloseTo(110);
  });

  it("alter + neuer Zähler: Summe beider Teile, nicht je Teil aufs Jahr hochgerechnet", () => {
    const old = { type: "WAERME", readings: [r("2026-01-01", 100), r("2026-06-30", 160)] };
    const neu = { type: "WAERME", readings: [r("2026-06-30", 0), r("2026-12-31", 50)] };
    expect(meterConsumption([old, neu])).toBeCloseTo(110);
  });

  it("nur Teiljahr ohne Wechsel wird weiter hochgerechnet (§ 9b HeizkostenV)", () => {
    const part = meterConsumption([{ type: "WAERME", readings: [r("2026-01-01", 0), r("2026-03-31", 50)] }]);
    expect(part).toBeGreaterThan(50);
  });
});
