import { describe, expect, it } from "vitest";
import { consumptions } from "./meter-consumption";

const r = (id: string, d: string, value: number) => ({ id, date: new Date(d), value });

describe("consumptions (#320)", () => {
  it("Verbrauch je Zeitraum, Abweichung zum Vorjahr über 30 % warnt", () => {
    const c = consumptions([r("c", "2025-12-31", 260), r("a", "2023-12-31", 100), r("b", "2024-12-31", 180)]);
    expect(c.get("a")).toMatchObject({ amount: null, warning: null });
    expect(c.get("b")).toMatchObject({ amount: 80, deltaPct: null, warning: null });
    expect(c.get("c")).toMatchObject({ amount: 80, warning: null });
    const d = consumptions([r("a", "2023-12-31", 100), r("b", "2024-12-31", 180), r("c", "2025-12-31", 300)]);
    expect(d.get("c")).toMatchObject({ amount: 120, warning: "deviation" });
    expect(d.get("c")!.deltaPct).toBeGreaterThan(30);
  });
  it("kein Verbrauch und gesunkener Stand warnen", () => {
    const c = consumptions([r("a", "2024-01-01", 50), r("b", "2025-01-01", 50), r("c", "2025-06-01", 40)]);
    expect(c.get("b")!.warning).toBe("none");
    expect(c.get("c")!.warning).toBe("negative");
  });
  it("Zwischenablesung zählt nicht als Vorjahr", () => {
    const c = consumptions([r("a", "2024-01-01", 0), r("m", "2024-03-01", 30), r("b", "2025-01-01", 100), r("c", "2026-01-01", 190)]);
    // b: 70 in 306 Tagen = Jahreszeitraum; c: 90 in 365 Tagen → +8 % gegenüber b
    expect(c.get("m")!.warning).toBeNull();
    expect(c.get("c")!.warning).toBeNull();
    expect(c.get("c")!.deltaPct).toBe(8);
  });
});
