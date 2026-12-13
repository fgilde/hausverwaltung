import { beforeEach, describe, expect, it, vi } from "vitest";

const lease = { startDate: new Date("2020-01-01T00:00:00Z"), rentCold: 800, unit: { building: { property: { rentCapPercent: 20 } } }, adjustments: [] as unknown[] };
vi.mock("@/lib/prisma", () => ({
  prisma: { lease: { findFirst: vi.fn(async () => lease) }, rentAdjustment: { create: vi.fn(async () => ({ id: "neu" })) } },
}));
const { createRentIncrease } = await import("./rent-increase-db");

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const staffel = (date: string, rent: number) => ({ type: "STAFFEL", effectiveDate: d(date), newRentCold: rent, applied: false });
const input = (effective: string, rent: number) =>
  ({ leaseId: "l1", effectiveDate: d(effective), newRentCold: rent, reason: "MIETSPIEGEL" }) as Parameters<typeof createRentIncrease>[1];

describe("Mieterhöhung nach § 558 und Staffelmiete (§ 557a Abs. 2)", () => {
  beforeEach(() => {
    lease.adjustments = [staffel("2021-01-01", 850), staffel("2022-01-01", 900), staffel("2023-01-01", 950)];
  });
  it("nach der letzten Stufe möglich, Kappungsgrenze aus der Staffelmiete", async () => {
    expect(await createRentIncrease("t", input("2026-03-01", 1100))).toEqual({ id: "neu" });
    // Bezug: 950 € am 01.03.2023, +20 % = 1.140 €
    expect(await createRentIncrease("t", input("2026-03-01", 1150))).toHaveProperty("error");
  });
  it("Sperrfrist läuft ab der letzten Staffelstufe", async () => {
    expect(await createRentIncrease("t", input("2023-06-01", 1000))).toHaveProperty("error");
  });
  it("während der Staffel ausgeschlossen", async () => {
    lease.adjustments.push(staffel("2027-01-01", 1000));
    const r = await createRentIncrease("t", input("2026-03-01", 1100));
    expect(r).toHaveProperty("error");
    expect((r as { error: string }).error).toMatch(/557a/);
  });
  it("bei Indexmiete ausgeschlossen", async () => {
    lease.adjustments = [{ type: "INDEX", effectiveDate: d("2022-01-01"), newRentCold: 850, applied: false }];
    expect((await createRentIncrease("t", input("2026-03-01", 900))) as { error: string }).toHaveProperty("error", expect.stringMatching(/557b/));
  });
});
