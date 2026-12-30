import { describe, expect, it } from "vitest";
import { leaseReadings } from "./lease-readings";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const r = (date: string, value: number) => ({ id: date, date: d(date), value });
const ids = (x: ReturnType<typeof leaseReadings>) => x.map((y) => y.reading.id);

describe("leaseReadings", () => {
  const all = [r("2023-12-31", 100), r("2024-06-30", 150), r("2024-12-31", 190), r("2025-07-02", 230), r("2025-12-31", 300)];

  it("nur die Mietzeit, neueste zuerst, Verbrauch ab der ersten Ablesung", () => {
    const x = leaseReadings(all, d("2024-06-30"), d("2024-12-31"));
    expect(ids(x)).toEqual(["2024-12-31", "2024-06-30"]);
    expect(x.map((y) => y.used)).toEqual([40, null]);
  });
  it("Ablesung kurz vor Einzug und kurz nach Auszug zählt mit", () => {
    expect(ids(leaseReadings(all, d("2024-01-01"), d("2025-06-30")))).toEqual(["2025-07-02", "2024-12-31", "2024-06-30", "2023-12-31"]);
  });
  it("Ablesung am Einzug vorhanden: frühere bleibt beim Vormieter", () => {
    expect(ids(leaseReadings([r("2024-01-01", 5), ...all], d("2024-01-01"), d("2024-06-30")))).toEqual(["2024-06-30", "2024-01-01"]);
  });
  it("weit entfernte Ablesungen gehören nicht dazu", () => {
    expect(ids(leaseReadings(all, d("2025-02-01"), d("2025-05-31")))).toEqual([]);
  });
  it("laufender Vertrag ohne Ende", () => {
    expect(ids(leaseReadings(all, d("2025-07-01"), null))).toEqual(["2025-12-31", "2025-07-02"]);
  });
});
