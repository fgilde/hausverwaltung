import { describe, it, expect, vi, beforeEach } from "vitest";

// Oberfläche: Gebäude an Ticket, Wartungsvertrag, Vertrag, wiederkehrender Ausgabe und Hausakte
const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() });
  return { ticket: m(), maintenanceContract: m(), contract: m(), expenseRule: m(), property: m(), unit: m(), building: m(), contractor: m(), user: m(), unitMeasure: m(), costAccount: m() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ requireWriter: async () => ({ id: "u1", tenantId: "t1", role: "ADMIN", name: "Test" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/ticket-history", () => ({ recordTicketUpdate: vi.fn() }));
vi.mock("@/server/expense-rules", () => ({ applyExpenseRules: vi.fn(), ruleEntryData: vi.fn() }));
vi.mock("@/lib/storage", () => ({ saveFile: vi.fn() }));
vi.mock("@/lib/document-file", () => ({ deleteDocumentStorage: vi.fn() }));
vi.mock("server-only", () => ({}));
const { createTicket, updateTicket, createMaintenance } = await import("./maintenance");
const { saveContract } = await import("./contracts");
const { saveExpenseRule } = await import("./expense-rules");
const { saveFeatures, saveMeasure } = await import("./unit-file");

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const ticket = { title: "Treppenhaus", category: "SCHADEN", priority: "MITTEL", propertyId: "prop1" };

beforeEach(() => {
  vi.clearAllMocks();
  // nur prop1 gehört zum Mandanten t1, „haupt“ ist ein Haus von prop1
  db.property.count.mockImplementation(async ({ where }: { where: { id: string; tenantId: string } }) => (where.id === "prop1" && where.tenantId === "t1" ? 1 : 0));
  db.property.findFirst.mockImplementation(async ({ where }: { where: { id: string; tenantId: string } }) => (where.id === "prop1" && where.tenantId === "t1" ? { id: "prop1" } : null));
  db.building.findFirst.mockImplementation(async ({ where }: { where: { id: string; propertyId: string } }) => (where.id === "haupt" && where.propertyId === "prop1" ? { id: "haupt" } : null));
  db.unit.count.mockResolvedValue(1);
  db.contractor.count.mockResolvedValue(0);
  db.user.count.mockResolvedValue(0);
  db.ticket.create.mockResolvedValue({ id: "tk1" });
  db.ticket.findFirst.mockResolvedValue({ status: "OFFEN", reporterId: null, visitAt: null, reporter: null });
});

describe("Ticket", () => {
  it("Haus ohne Wohnung speichern, mit Wohnung zählt deren Haus", async () => {
    expect(await createTicket({}, form({ ...ticket, buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.ticket.create).toHaveBeenCalledWith({ data: expect.objectContaining({ propertyId: "prop1", buildingId: "haupt", unitId: null }) });
    expect(await createTicket({}, form({ ...ticket, buildingId: "haupt", unitId: "w1" }))).toEqual({ ok: true });
    expect(db.ticket.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ buildingId: null, unitId: "w1" }) });
  });

  it("fremdes Haus, fremdes Objekt, fremder Handwerker oder Bearbeiter: abgelehnt", async () => {
    expect((await createTicket({}, form({ ...ticket, buildingId: "fremd" }))).error).toMatch(/Gebäude/);
    expect((await createTicket({}, form({ ...ticket, propertyId: "anderer-mandant" }))).error).toMatch(/Objekt/);
    expect((await createTicket({}, form({ ...ticket, contractorId: "c-fremd" }))).error).toMatch(/Handwerker/);
    expect((await updateTicket({}, form({ ...ticket, id: "tk1", status: "OFFEN", assigneeId: "u-fremd" }))).error).toMatch(/Bearbeiter/);
    expect(db.ticket.create).not.toHaveBeenCalled();
    expect(db.ticket.updateMany).not.toHaveBeenCalled();
  });
});

describe("Wartungsvertrag und Vertrag", () => {
  it("Wartung nur für ein Haus des Objekts", async () => {
    const w = { propertyId: "prop1", title: "Heizung", intervalMonths: "12", nextDue: "2026-09-01" };
    expect(await createMaintenance({}, form({ ...w, buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.maintenanceContract.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt" }) });
    expect((await createMaintenance({}, form({ ...w, buildingId: "fremd" }))).error).toMatch(/Gebäude/);
  });

  it("Vertrag: Haus braucht ein Objekt, zu dem es gehört", async () => {
    const c = { kind: "VERSORGUNG", name: "Allgemeinstrom Haus 2" };
    expect(await saveContract({}, form({ ...c, propertyId: "prop1", buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.contract.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt" }) });
    expect((await saveContract({}, form({ ...c, buildingId: "haupt" }))).error).toMatch(/Gebäude/);
  });
});

describe("Wiederkehrende Ausgabe", () => {
  const r = { name: "Stadtwerke Haus 2", propertyId: "prop1", account: "type:BELEUCHTUNG", matchText: "4711", parts: "[]" };

  it("speichert das Haus; bei WEG abgelehnt", async () => {
    expect(await saveExpenseRule({}, form({ ...r, buildingId: "haupt" }))).toEqual({ ok: true });
    expect(db.expenseRule.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt" }) });
    db.property.findFirst.mockResolvedValue({ id: "prop1", management: "WEG" });
    expect((await saveExpenseRule({}, form({ ...r, buildingId: "haupt" }))).error).toMatch(/Untergemeinschaft/);
  });
});

describe("Hausakte je Gebäude", () => {
  it("Ausstattung am Gebäude, nicht am Objekt", async () => {
    expect(await saveFeatures({}, form({ propertyId: "prop1", buildingId: "haupt", "f.energyType": "VERBRAUCH", "f.energyValue": "140" }))).toEqual({ ok: true });
    expect(db.building.update).toHaveBeenCalledWith({ where: { id: "haupt" }, data: { features: { energyType: "VERBRAUCH", energyValue: 140 } } });
    expect(db.property.update).not.toHaveBeenCalled();
  });

  it("Maßnahme am Haus bekommt das Gebäude; fremdes Gebäude: nicht gefunden", async () => {
    expect(await saveMeasure({}, form({ propertyId: "prop1", buildingId: "haupt", title: "Dach", kind: "INSTANDSETZUNG", startDate: "2026-04-01" }))).toEqual({ ok: true });
    expect(db.unitMeasure.create).toHaveBeenCalledWith({ data: expect.objectContaining({ buildingId: "haupt", unitId: null, propertyId: "prop1" }) });
    expect((await saveMeasure({}, form({ propertyId: "prop1", buildingId: "fremd", title: "Dach", kind: "INSTANDSETZUNG", startDate: "2026-04-01" }))).error).toBe("Nicht gefunden");
  });
});
