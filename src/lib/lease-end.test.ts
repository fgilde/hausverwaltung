import { describe, expect, it, vi } from "vitest";

const calls: unknown[] = [];
vi.mock("@/lib/prisma", () => ({
  prisma: {
    lease: { findMany: vi.fn(async (q: unknown) => { calls.push(q); return []; }), findFirst: vi.fn(async ({ where }: { where: { id: string } }) => (where.id === "offen" ? { endDate: null } : { endDate: new Date("2027-03-31") })) },
    rentAdjustment: {
      count: vi.fn(async (q: unknown) => { calls.push(q); return 3; }), deleteMany: vi.fn(async (q: unknown) => { calls.push(q); return { count: 2 }; }) },
  },
}));
const { countStepsAfterEnd, dropStepsAfterEnd, endBeforeStart, overlappingLeases, withinLease } = await import("./lease-end");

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

  it("zählt vorab genau die Stufen, die gelöscht würden", async () => {
    calls.length = 0;
    expect(await countStepsAfterEnd("t1", "l1", new Date("2027-03-31"))).toBe(3);
    await dropStepsAfterEnd("t1", "l1");
    expect(calls[0]).toEqual(calls[1]);
  });

  it("Ende vor Beginn", () => {
    const start = new Date("2027-03-01");
    expect(endBeforeStart(start, new Date("2027-02-28"))).toBe(true);
    expect(endBeforeStart(start, start)).toBe(false);
    expect(endBeforeStart(start, null)).toBe(false);
  });

  it("Überschneidung: befristet und unbefristet, ohne den eigenen Vertrag", async () => {
    calls.length = 0;
    const [start, end] = [new Date("2027-01-01"), new Date("2027-12-31")];
    await overlappingLeases("t1", "u1", start, end, "l1");
    await overlappingLeases("t1", "u1", start, null);
    const or = [{ endDate: null }, { endDate: { gte: start } }];
    expect(calls[0]).toMatchObject({ where: { tenantId: "t1", unitId: "u1", id: { not: "l1" }, startDate: { lte: end }, OR: or } });
    expect((calls[1] as { where: unknown }).where).toEqual({ tenantId: "t1", unitId: "u1", OR: or });
  });
});
