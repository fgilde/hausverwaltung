import { describe, it, expect, vi, beforeEach } from "vitest";

// Mietminderungen über REST/MCP (#265): Sollstellungen werden mit dem Stand vor der Änderung nachgezogen
const db = vi.hoisted(() => ({
  lease: { findFirst: vi.fn(), findMany: vi.fn() },
  rentReduction: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
}));
const sync = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: (r: string) => r === "ADMIN", WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("@/server/outbox", () => ({ deliverEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api-ops", () => ({ syncReductionCharges: sync }));
const { apiCreate, apiUpdate, apiDelete, listEntities } = await import("./api-write");
const { listLeases } = await import("./api-data");

const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API Bot" };
const cur = { id: "r1", tenantId: "t1", leaseId: "l1", from: new Date("2026-03-01"), to: new Date("2026-04-30"), pct: 20, amount: null, warm: true, reason: "Schimmel" };

beforeEach(() => {
  vi.resetAllMocks();
  db.lease.findFirst.mockResolvedValue({ id: "l1" });
  db.rentReduction.findFirst.mockResolvedValue(cur);
  db.rentReduction.findMany.mockResolvedValue([cur]);
  db.rentReduction.create.mockResolvedValue({ id: "r2" });
  db.rentReduction.updateMany.mockResolvedValue({ count: 1 });
});

/** Stand vor der Änderung: erst lesen, dann schreiben, dann nachziehen. */
function expectSynced(write: ReturnType<typeof vi.fn>) {
  expect(db.rentReduction.findMany).toHaveBeenCalledWith({ where: { tenantId: "t1", leaseId: "l1" } });
  expect(sync).toHaveBeenCalledExactlyOnceWith("t1", "l1", [cur]);
  const [read, wrote, synced] = [db.rentReduction.findMany, write, sync].map((f) => f.mock.invocationCallOrder[0]);
  expect(read).toBeLessThan(wrote);
  expect(wrote).toBeLessThan(synced);
}

describe("rent-reduction über API/MCP (#265)", () => {
  it("steht in list_entities mit Feldern", () => {
    expect(listEntities().find((e) => e.entity === "rent-reduction")).toMatchObject({
      creatable: true, updatable: true, fields: ["leaseId", "from", "to", "pct", "amount", "warm", "reason"], relations: ["leaseId"],
    });
  });

  it("anlegen: warm ist Standard, Sollstellungen werden nachgezogen", async () => {
    await expect(apiCreate(p, "rent-reduction", { leaseId: "l1", from: "2026-05-01", pct: 12.5, to: null })).resolves.toEqual({ id: "r2" });
    expect(db.lease.findFirst).toHaveBeenCalledWith({ where: { id: "l1", tenantId: "t1" }, select: { id: true } });
    expect(db.rentReduction.create.mock.calls[0][0].data).toEqual({ leaseId: "l1", from: new Date("2026-05-01"), pct: 12.5, warm: true, tenantId: "t1" });
    expectSynced(db.rentReduction.create);
  });

  it("ändern: nur gesendete Felder, Vertrag bleibt", async () => {
    await apiUpdate(p, "rent-reduction", "r1", { warm: false });
    expect(db.rentReduction.updateMany).toHaveBeenCalledWith({ where: { id: "r1", tenantId: "t1" }, data: { warm: false } });
    expectSynced(db.rentReduction.updateMany);
  });

  it("ändern: Wechsel von Prozent auf Betrag, null leert Ende und Grund", async () => {
    await apiUpdate(p, "rent-reduction", "r1", { pct: null, amount: 75, to: null, reason: "" });
    expect(db.rentReduction.updateMany.mock.calls[0][0].data).toEqual({ pct: null, amount: 75, to: null, reason: null });
    expectSynced(db.rentReduction.updateMany);
  });

  it("löschen zieht nach", async () => {
    await expect(apiDelete(p, "rent-reduction", "r1")).resolves.toEqual({ id: "r1", deleted: 1 });
    expect(db.rentReduction.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
    expectSynced(db.rentReduction.delete);
  });

  it.each([
    [{ from: undefined }, /Beginn/],
    [{ from: "quatsch" }, /Beginn/],
    [{ to: "quatsch" }, /ungültiges Datum/],
    [{ to: "2026-04-30" }, /Ende vor Beginn/],
    [{ pct: undefined }, /Prozent oder Betrag/],
    [{ amount: 50 }, /Prozent oder Betrag/],
    [{ pct: 0 }, /zwischen 0 und 100/],
    [{ pct: 101 }, /zwischen 0 und 100/],
    [{ pct: undefined, amount: 0 }, /größer 0/],
    [{ leaseId: undefined }, /leaseId/],
  ])("anlegen lehnt %o ab", async (patch, message) => {
    const r = apiCreate(p, "rent-reduction", { leaseId: "l1", from: "2026-05-01", pct: 10, ...patch });
    await expect(r).rejects.toMatchObject({ status: 400, message: expect.stringMatching(message) });
    expect(db.rentReduction.create).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it.each([
    [{ amount: 75 }, /Prozent oder Betrag/],
    [{ pct: null }, /Prozent oder Betrag/],
    [{ to: "2026-02-01" }, /Ende vor Beginn/],
    [{ from: "2026-05-01" }, /Ende vor Beginn/],
    [{ from: null }, /from/],
    [{ leaseId: "l2" }, /Nachträglich nicht änderbar/],
  ])("ändern prüft den zusammengeführten Stand: %o", async (patch, message) => {
    await expect(apiUpdate(p, "rent-reduction", "r1", patch)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(message) });
    expect(db.rentReduction.updateMany).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it("fremder Vertrag, fremde Minderung und fehlende Schreibrolle abgelehnt", async () => {
    db.lease.findFirst.mockResolvedValue(null);
    await expect(apiCreate(p, "rent-reduction", { leaseId: "fremd", from: "2026-05-01", pct: 10 })).rejects.toMatchObject({ status: 400 });
    db.rentReduction.findFirst.mockResolvedValue(null);
    await expect(apiUpdate(p, "rent-reduction", "fremd", { pct: 10 })).rejects.toMatchObject({ status: 404 });
    await expect(apiDelete(p, "rent-reduction", "fremd")).rejects.toMatchObject({ status: 404 });
    await expect(apiDelete({ ...p, role: "READONLY" as never }, "rent-reduction", "r1")).rejects.toMatchObject({ status: 403 });
    expect(sync).not.toHaveBeenCalled();
  });

  it("list_leases liefert Minderungen mit Zahlen", async () => {
    db.lease.findMany.mockResolvedValue([{
      id: "l1", unitId: "e1", unit: { label: "WE 1", building: { property: { name: "Haus" } } }, renters: [], components: [], occupancies: [], residents: [], deposit: null,
      rentCold: "500", personCount: 1, paymentReference: null, startDate: new Date("2026-01-01"), endDate: null, custom: null,
      reductions: [{ ...cur, pct: "20.00" }],
    }]);
    expect((await listLeases("t1"))[0].reductions).toEqual([{ id: "r1", from: "2026-03-01", to: "2026-04-30", pct: 20, amount: null, warm: true, reason: "Schimmel" }]);
  });
});
