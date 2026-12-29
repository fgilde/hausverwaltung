import { describe, expect, it, vi } from "vitest";

const calls: unknown[] = [];
vi.mock("@/lib/prisma", () => ({
  prisma: {
    lease: { findFirst: vi.fn(async ({ where }: { where: { id: string } }) => (where.id === "offen" ? { endDate: null } : { endDate: new Date("2027-03-31") })) },
    rentAdjustment: { deleteMany: vi.fn(async (q: unknown) => { calls.push(q); return { count: 2 }; }) },
  },
}));
const { dropStepsAfterEnd, withinLease } = await import("./lease-end");

describe("Vertragsende", () => {
  it("löscht offene Stufen nach dem Ende, verschickte Verlangen bleiben", async () => {
    expect(await dropStepsAfterEnd("t1", "l1")).toBe(2);
    expect(calls[0]).toEqual({ where: { tenantId: "t1", leaseId: "l1", applied: false, effectiveDate: { gt: new Date("2027-03-31") }, emailId: null, letterId: null } });
  });

  it("ohne Ende nichts löschen", async () => {
    calls.length = 0;
    expect(await dropStepsAfterEnd("t1", "offen")).toBe(0);
    expect(calls).toEqual([]);
  });

  it("Stufen nach dem Ende zählen nicht", () => {
    expect(withinLease(new Date("2027-04-01"), new Date("2027-03-31"))).toBe(false);
    expect(withinLease(new Date("2027-03-01"), new Date("2027-03-31"))).toBe(true);
    expect(withinLease(new Date("2030-01-01"), null)).toBe(true);
  });
});
