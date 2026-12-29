import { describe, it, expect, vi, beforeEach } from "vitest";

// Ticket und Wartungsvertrag: Zuordnungen nur zu Datensätzen des eigenen Mandanten
const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn(), count: vi.fn() });
  return { ticket: m(), maintenanceContract: m(), property: m(), unit: m(), contractor: m(), user: m() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ requireWriter: async () => ({ id: "u1", tenantId: "t1", role: "ADMIN", name: "Test" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/ticket-history", () => ({ recordTicketUpdate: vi.fn() }));
const { createTicket, updateTicket, createMaintenance } = await import("./maintenance");

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const ticket = { title: "Heizung", category: "STOERUNG", priority: "MITTEL" };
// nur Datensätze mit „eigen“ im Namen gehören zum Mandanten t1
const own = async ({ where }: { where: { id: string; tenantId: string } }) => (where.tenantId === "t1" && where.id.startsWith("eigen") ? 1 : 0);

beforeEach(() => {
  vi.clearAllMocks();
  for (const x of [db.property, db.unit, db.contractor, db.user]) x.count.mockImplementation(own);
  db.property.findFirst.mockImplementation(async (a: { where: { id: string; tenantId: string } }) => ((await own(a)) ? { id: a.where.id } : null));
  db.contractor.findFirst.mockImplementation(async (a: { where: { id: string; tenantId: string } }) => ((await own(a)) ? { id: a.where.id } : null));
  db.ticket.create.mockResolvedValue({ id: "tk1" });
  db.ticket.findFirst.mockResolvedValue({ status: "OFFEN", reporterId: null, visitAt: null, reporter: null });
});

describe("Ticket", () => {
  it("eigene Zuordnungen: gespeichert", async () => {
    expect(await createTicket({}, form({ ...ticket, propertyId: "eigen-o", unitId: "eigen-w", contractorId: "eigen-h", assigneeId: "eigen-b" }))).toEqual({ ok: true });
    expect(db.ticket.create).toHaveBeenCalledTimes(1);
  });

  it("fremdes Objekt, fremde Wohnung, fremder Handwerker oder Bearbeiter: abgelehnt", async () => {
    expect((await createTicket({}, form({ ...ticket, propertyId: "fremd-o" }))).error).toMatch(/Objekt/);
    expect((await createTicket({}, form({ ...ticket, unitId: "fremd-w" }))).error).toMatch(/Einheit/);
    expect((await createTicket({}, form({ ...ticket, contractorId: "fremd-h" }))).error).toMatch(/Handwerker/);
    expect((await updateTicket({}, form({ ...ticket, id: "tk1", status: "OFFEN", assigneeId: "fremd-b" }))).error).toMatch(/Bearbeiter/);
    expect(db.ticket.create).not.toHaveBeenCalled();
    expect(db.ticket.updateMany).not.toHaveBeenCalled();
  });
});

describe("Wartungsvertrag", () => {
  it("fremder Handwerker beim Anlegen: abgelehnt", async () => {
    const w = { propertyId: "eigen-o", title: "Heizung", intervalMonths: "12", nextDue: "2026-09-01" };
    expect((await createMaintenance({}, form({ ...w, contractorId: "fremd-h" }))).error).toMatch(/Handwerker/);
    expect(db.maintenanceContract.create).not.toHaveBeenCalled();
    expect(await createMaintenance({}, form({ ...w, contractorId: "eigen-h" }))).toEqual({ ok: true });
  });
});
