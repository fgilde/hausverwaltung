import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() });
  return { lease: m(), unit: m(), person: m(), meeting: m(), ticket: m(), property: m(), rentAdjustment: m() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: (r: string) => r === "ADMIN", WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("@/server/outbox", () => ({ deliverEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("server-only", () => ({}));
const { apiCreate, apiUpdate, NULLABLE } = await import("./api-write");

const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API Bot" };
const cur = { unitId: "w1", startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") };
const neu = { unitId: "w1", personId: "p1", startDate: "2027-01-01", rentCold: 500, personCount: 1 };

beforeEach(() => {
  vi.resetAllMocks();
  for (const m of Object.values(db)) {
    m.findFirst.mockResolvedValue({ id: "x" });
    m.findMany.mockResolvedValue([]);
    m.updateMany.mockResolvedValue({ count: 1 });
    m.deleteMany.mockResolvedValue({ count: 0 });
    m.create.mockResolvedValue({ id: "neu" });
  }
  db.lease.findFirst.mockResolvedValue(cur);
});

describe("Felder leeren über API/MCP", () => {
  it.each([null, ""])("Vertragsende und Kündigungsfrist mit %j", async (leer) => {
    await apiUpdate(p, "lease", "l1", { endDate: leer, noticePeriodM: leer });
    expect(db.lease.updateMany.mock.calls[0][0].data).toEqual({ endDate: null, noticePeriodM: null });
  });
  it("Einheit, Versammlung, Ticket", async () => {
    await apiUpdate(p, "unit", "w1", { rooms: null });
    expect(db.unit.updateMany.mock.calls[0][0].data).toEqual({ rooms: null });
    await apiUpdate(p, "meeting", "m1", { location: "" });
    expect(db.meeting.updateMany.mock.calls[0][0].data).toEqual({ location: null });
    await apiUpdate(p, "ticket", "k1", { dueDate: null, unitId: null });
    expect(db.ticket.updateMany.mock.calls[0][0].data).toEqual({ dueDate: null, unitId: null });
  });
  it("nur Spalten, die leer sein dürfen", () => {
    const model: Record<string, string> = { maintenance: "MaintenanceContract" };
    for (const [entity, keys] of Object.entries(NULLABLE)) {
      const m = Prisma.dmmf.datamodel.models.find((x) => x.name === (model[entity] ?? entity[0].toUpperCase() + entity.slice(1)))!;
      for (const k of keys) expect(m.fields.find((f) => f.name === k)?.isRequired, `${entity}.${k}`).toBe(false);
    }
  });
});

describe("Laufzeit des Mietvertrags über API/MCP", () => {
  it("Ende vor Beginn und ungültiges Datum: 400", async () => {
    await expect(apiCreate(p, "lease", { ...neu, endDate: "2026-06-30" })).rejects.toMatchObject({ status: 400 });
    // Teil-Update gegen den gespeicherten Beginn
    await expect(apiUpdate(p, "lease", "l1", { endDate: "2025-12-31" })).rejects.toMatchObject({ status: 400 });
    await expect(apiUpdate(p, "lease", "l1", { endDate: "quatsch" })).rejects.toMatchObject({ status: 400 });
    expect(db.lease.create).not.toHaveBeenCalled();
    expect(db.lease.updateMany).not.toHaveBeenCalled();
  });
  it("Überschneidung: 409, mit allowOverlap gespeichert", async () => {
    db.lease.findMany.mockResolvedValue([{ id: "l9" }]);
    await expect(apiCreate(p, "lease", neu)).rejects.toMatchObject({ status: 409 });
    await expect(apiCreate(p, "lease", { ...neu, allowOverlap: true })).resolves.toEqual({ id: "neu" });
    await expect(apiUpdate(p, "lease", "l1", { endDate: null })).rejects.toMatchObject({ status: 409 });
  });
  it("andere Felder prüfen die Laufzeit nicht", async () => {
    db.lease.findMany.mockResolvedValue([{ id: "l9" }]);
    await expect(apiUpdate(p, "lease", "l1", { rentCold: 510 })).resolves.toMatchObject({ updated: 1 });
  });
  it("meldet gelöschte Mietstufen", async () => {
    db.rentAdjustment.deleteMany.mockResolvedValue({ count: 2 });
    await expect(apiUpdate(p, "lease", "l1", { endDate: "2026-06-30" })).resolves.toEqual({ id: "l1", updated: 1, droppedSteps: 2 });
  });
});
