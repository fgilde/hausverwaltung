import { describe, it, expect, vi, beforeEach } from "vitest";

// Oberfläche: Kostenposition, Zähler und Versicherung einem Gebäude zuordnen
const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn(), count: vi.fn(), update: vi.fn() });
  return { costEntry: m(), costUnitShare: m(), costAccount: m(), costBooking: { ...m(), aggregate: vi.fn() }, property: m(), unit: m(), building: m(), meter: m(), insurance: m(), $transaction: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ requireWriter: async () => ({ id: "u1", tenantId: "t1", role: "ADMIN" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/weg", () => ({ subcommunityValid: async () => true }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("server-only", () => ({}));
const { createCost, updateCost } = await import("./costs");
const { createMeter, updateMeter } = await import("./objects");
const { createInsurance, updateInsurance, bookInsuranceAsCost } = await import("./niche");

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const cost = { propertyId: "prop1", year: "2026", account: "type:HEIZUNG", amount: "1000", method: "CONSUMPTION", umlagefaehig: "true" };

beforeEach(() => {
  vi.clearAllMocks();
  db.property.findFirst.mockResolvedValue({ id: "prop1" });
  db.property.count.mockResolvedValue(1);
  db.unit.count.mockResolvedValue(1);
  db.costBooking.aggregate.mockResolvedValue({ _count: 0, _sum: { amount: null } });
  db.$transaction.mockResolvedValue([]);
  // „haupt“ gehört zu prop1, alles andere nicht
  db.building.findFirst.mockImplementation(async ({ where }: { where: { id: string; propertyId: string } }) =>
    where.id === "haupt" && where.propertyId === "prop1" ? { id: "haupt" } : null,
  );
});

describe("Kostenposition", () => {
  it("speichert das Gebäude des Objekts", async () => {
    expect(await createCost({}, form({ ...cost, buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.costEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt" }) });
  });

  it("lehnt ein Gebäude eines anderen Objekts ab", async () => {
    expect(await createCost({}, form({ ...cost, buildingId: "fremd" }))).toEqual({ error: expect.stringMatching(/Gebäude/) });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("WEG-Objekt: Gebäude abgelehnt, Hinweis auf die Untergemeinschaft", async () => {
    db.property.findFirst.mockResolvedValue({ id: "prop1", management: "WEG" });
    expect(await createCost({}, form({ ...cost, buildingId: "haupt" }))).toEqual({ error: expect.stringMatching(/Untergemeinschaft/) });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("„Ganzes Objekt“ beim Bearbeiten löst die Zuordnung", async () => {
    db.costEntry.updateMany.mockResolvedValue({ count: 1 });
    expect(await updateCost({}, form({ ...cost, id: "k1", buildingId: "" }))).toEqual({ ok: true });
    expect(db.costEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ buildingId: null }) }));
  });
});

describe("Zähler", () => {
  const meter = { type: "GAS", serialNo: "G-1" };

  it("Zähler am Objekt mit Gebäude anlegen, fremdes Gebäude abgelehnt", async () => {
    expect((await createMeter({}, form({ ...meter, propertyId: "prop1", buildingId: "haupt" }))).error).toBeUndefined();
    expect(db.meter.create).toHaveBeenCalledWith({ data: expect.objectContaining({ propertyId: "prop1", buildingId: "haupt" }) });
    expect((await createMeter({}, form({ ...meter, propertyId: "prop1", buildingId: "fremd" }))).error).toMatch(/Gebäude/);
  });

  it("Zähler einer Einheit bekommt kein Gebäude", async () => {
    expect((await createMeter({}, form({ ...meter, unitId: "u1", buildingId: "haupt" }))).error).toMatch(/nur Zählern am Objekt/);
    db.meter.findFirst.mockResolvedValue({ unitId: "u1", propertyId: null });
    expect((await updateMeter({}, form({ ...meter, id: "m2", buildingId: "haupt" }))).error).toMatch(/nur Zählern am Objekt/);
    expect(db.meter.updateMany).not.toHaveBeenCalled();
  });

  it("Zähler am Objekt bearbeiten: Gebäude setzen und lösen", async () => {
    db.meter.findFirst.mockResolvedValue({ unitId: null, propertyId: "prop1" });
    await updateMeter({}, form({ ...meter, id: "m1", buildingId: "haupt" }));
    expect(db.meter.updateMany).toHaveBeenLastCalledWith({ where: { id: "m1", tenantId: "t1" }, data: expect.objectContaining({ buildingId: "haupt" }) });
    await updateMeter({}, form({ ...meter, id: "m1", buildingId: "" }));
    expect(db.meter.updateMany).toHaveBeenLastCalledWith({ where: { id: "m1", tenantId: "t1" }, data: expect.objectContaining({ buildingId: null }) });
  });
});

describe("Versicherung", () => {
  const ins = { propertyId: "prop1", type: "GEBAEUDE", insurer: "Muster AG", premium: "1200" };

  it("Police nur für ein Gebäude anlegen, fremdes Gebäude und WEG abgelehnt", async () => {
    expect(await createInsurance({}, form({ ...ins, buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.insurance.create).toHaveBeenCalledWith({ data: expect.objectContaining({ propertyId: "prop1", buildingId: "haupt" }) });
    expect(await createInsurance({}, form({ ...ins, buildingId: "fremd" }))).toEqual({ error: expect.stringMatching(/Gebäude/) });
    db.property.findFirst.mockResolvedValue({ id: "prop1", management: "WEG" });
    expect(await createInsurance({}, form({ ...ins, buildingId: "haupt" }))).toEqual({ error: expect.stringMatching(/Untergemeinschaft/) });
    expect(db.insurance.create).toHaveBeenCalledTimes(1);
  });

  it("„Ganzes Objekt“ beim Bearbeiten löst die Zuordnung", async () => {
    db.insurance.updateMany.mockResolvedValue({ count: 1 });
    expect(await updateInsurance({}, form({ ...ins, id: "i1", buildingId: "" }))).toEqual({ ok: true });
    expect(db.insurance.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ buildingId: null }) }));
  });

  it("als Kosten buchen: nur Policen desselben Gebäudes, Position nur für dieses Gebäude", async () => {
    db.insurance.findFirst.mockResolvedValue({ propertyId: "prop1", buildingId: "haupt" });
    db.insurance.findMany.mockResolvedValue([{ premium: 1200, startDate: null, endDate: null }]);
    db.costEntry.findFirst.mockResolvedValue(null);
    await bookInsuranceAsCost(form({ id: "i1", year: "2026" }));
    expect(db.insurance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "t1", propertyId: "prop1", buildingId: "haupt" } }));
    expect(db.costEntry.findFirst).toHaveBeenCalledWith({ where: { tenantId: "t1", propertyId: "prop1", year: 2026, type: "VERSICHERUNG", buildingId: "haupt" } });
    expect(db.costEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt", amount: 1200, type: "VERSICHERUNG" }) });
  });

  it("Police fürs ganze Objekt bucht weiter eine Position ohne Gebäude", async () => {
    db.insurance.findFirst.mockResolvedValue({ propertyId: "prop1", buildingId: null });
    db.insurance.findMany.mockResolvedValue([{ premium: 600, startDate: null, endDate: null }]);
    db.costEntry.findFirst.mockResolvedValue({ id: "k9" });
    await bookInsuranceAsCost(form({ id: "i2", year: "2026" }));
    expect(db.costEntry.findFirst).toHaveBeenCalledWith({ where: expect.objectContaining({ buildingId: null }) });
    expect(db.costEntry.update).toHaveBeenCalledWith({ where: { id: "k9" }, data: { amount: 600 } });
  });
});
