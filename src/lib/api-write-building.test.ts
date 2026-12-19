import { describe, it, expect, vi, beforeEach } from "vitest";

// REST/MCP: Kostenposition und Haupt-/Allgemeinzähler einem Gebäude zuordnen
const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() });
  return { costEntry: m(), costUnitShare: m(), unit: m(), property: m(), subcommunity: m(), building: m(), meter: m(), costAccount: m(), $transaction: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("@/server/outbox", () => ({ deliverEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("server-only", () => ({}));
const { apiCreate, apiUpdate } = await import("./api-write");

const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API Bot" };
const cost = { propertyId: "prop1", year: 2026, type: "HEIZUNG", amount: 1000, method: "CONSUMPTION", umlagefaehig: true };
// Gebäude „haupt“ gehört zu prop1, „anders“ zu einem anderen Objekt desselben Mandanten
const building = (where: { id: string; propertyId?: string }) =>
  where.id === "haupt" && (!where.propertyId || where.propertyId === "prop1") ? { id: "haupt" } : where.id === "anders" && !where.propertyId ? { id: "anders" } : null;

beforeEach(() => {
  vi.clearAllMocks();
  db.property.findFirst.mockResolvedValue({ id: "prop1" });
  db.building.findFirst.mockImplementation(async ({ where }: { where: { id: string; propertyId?: string } }) => building(where));
});

describe("Kostenposition mit Gebäude", () => {
  it("legt an, wenn das Gebäude zum Objekt gehört", async () => {
    db.costEntry.create.mockResolvedValue({ id: "k1" });
    expect(await apiCreate(p, "cost", { ...cost, buildingId: "haupt" })).toEqual({ id: "k1" });
    expect(db.costEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt", tenantId: "t1" }) });
  });

  it("lehnt ein Gebäude eines anderen Objekts ab", async () => {
    await expect(apiCreate(p, "cost", { ...cost, buildingId: "anders" })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/buildingId/) });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("WEG-Objekt: kein Gebäude, dort gibt es die Untergemeinschaft", async () => {
    db.property.findFirst.mockResolvedValue({ id: "prop1", management: "WEG" });
    await expect(apiCreate(p, "cost", { ...cost, buildingId: "haupt" })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Untergemeinschaft/) });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("Update: Gebäude setzen (mit Prüfung am Objekt der Position), null löst die Zuordnung", async () => {
    db.costEntry.findFirst.mockResolvedValue({ id: "k1", propertyId: "prop1", method: "AREA" });
    db.costEntry.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "cost", "k1", { buildingId: "haupt" });
    expect(db.costEntry.updateMany).toHaveBeenLastCalledWith({ where: { id: "k1", tenantId: "t1" }, data: { buildingId: "haupt" } });
    await apiUpdate(p, "cost", "k1", { buildingId: null });
    expect(db.costEntry.updateMany).toHaveBeenLastCalledWith({ where: { id: "k1", tenantId: "t1" }, data: { buildingId: null } });
    await expect(apiUpdate(p, "cost", "k1", { buildingId: "anders" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("Zähler mit Gebäude", () => {
  const meter = { type: "GAS", serialNo: "G-1" };

  it("Zähler am Objekt: Gebäude des Objekts erlaubt, fremdes abgelehnt", async () => {
    db.meter.create.mockResolvedValue({ id: "m1" });
    expect(await apiCreate(p, "meter", { ...meter, propertyId: "prop1", buildingId: "haupt" })).toEqual({ id: "m1" });
    expect(db.meter.create).toHaveBeenCalledWith({ data: expect.objectContaining({ propertyId: "prop1", buildingId: "haupt" }) });
    await expect(apiCreate(p, "meter", { ...meter, propertyId: "prop1", buildingId: "anders" })).rejects.toMatchObject({ status: 400 });
  });

  it("Zähler einer Einheit: kein Gebäude", async () => {
    db.unit.findFirst.mockResolvedValue({ id: "u1" });
    await expect(apiCreate(p, "meter", { ...meter, unitId: "u1", buildingId: "haupt" })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/nur Zählern am Objekt/) });
    db.meter.findFirst.mockResolvedValue({ propertyId: null, unitId: "u1" });
    await expect(apiUpdate(p, "meter", "m2", { buildingId: "haupt" })).rejects.toMatchObject({ status: 400 });
    expect(db.meter.updateMany).not.toHaveBeenCalled();
  });

  it("Update am Objektzähler: setzen und lösen", async () => {
    db.meter.findFirst.mockResolvedValue({ propertyId: "prop1", unitId: null });
    db.meter.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "meter", "m1", { buildingId: "haupt" });
    expect(db.meter.updateMany).toHaveBeenLastCalledWith({ where: { id: "m1", tenantId: "t1" }, data: { buildingId: "haupt" } });
    await apiUpdate(p, "meter", "m1", { buildingId: null });
    expect(db.meter.updateMany).toHaveBeenLastCalledWith({ where: { id: "m1", tenantId: "t1" }, data: { buildingId: null } });
  });
});
