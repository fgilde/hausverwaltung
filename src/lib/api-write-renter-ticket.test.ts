import { describe, it, expect, vi, beforeEach } from "vitest";

// Mitmieter über die API (#118) und Ticket-Verlauf (#119)
const db = {
  lease: { findFirst: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn() },
  unit: { findFirst: vi.fn() },
  person: { findFirst: vi.fn(), count: vi.fn() },
  renter: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  ticket: { findFirst: vi.fn(), updateMany: vi.fn() },
  ticketUpdate: { create: vi.fn() },
};
const notifyUsers = vi.fn();
const notifyByEmail = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers, notifyByEmail }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => `L:${k}` }));
vi.mock("server-only", () => ({}));
const { apiCreate, apiUpdate, apiDelete, ENTITIES } = await import("./api-write");

const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API Bot" };
const found = (id = "x") => Promise.resolve({ id });

beforeEach(() => {
  vi.clearAllMocks();
  db.lease.findFirst.mockImplementation(() => found());
  db.person.findFirst.mockImplementation(() => found());
  db.unit.findFirst.mockImplementation(() => found());
  db.renter.findFirst.mockResolvedValue(null);
  db.renter.create.mockResolvedValue({ id: "r1" });
  db.lease.create.mockResolvedValue({ id: "l1" });
  db.ticketUpdate.create.mockResolvedValue({ id: "tu1" });
  db.ticket.updateMany.mockResolvedValue({ count: 1 });
});

describe("renter (#118)", () => {
  it("ist eine Entität der Schreibschicht", () => {
    expect(ENTITIES).toContain("renter");
  });

  it("legt einen Mitmieter mandanten-gescopt an", async () => {
    expect(await apiCreate(p, "renter", { leaseId: "l1", personId: "p2" })).toEqual({ id: "r1" });
    expect(db.lease.findFirst).toHaveBeenCalledWith({ where: { id: "l1", tenantId: "t1" }, select: { id: true } });
    expect(db.person.findFirst).toHaveBeenCalledWith({ where: { id: "p2", tenantId: "t1" }, select: { id: true } });
    expect(db.renter.create).toHaveBeenCalledWith({ data: { leaseId: "l1", personId: "p2", tenantId: "t1" } });
  });

  it("lehnt Vertrag oder Person eines anderen Mandanten ab", async () => {
    db.person.findFirst.mockResolvedValue(null);
    await expect(apiCreate(p, "renter", { leaseId: "l1", personId: "fremd" })).rejects.toThrow(/personId: nicht gefunden/);
    db.lease.findFirst.mockResolvedValue(null);
    await expect(apiCreate(p, "renter", { leaseId: "fremd", personId: "p2" })).rejects.toThrow(/leaseId: nicht gefunden/);
    expect(db.renter.create).not.toHaveBeenCalled();
  });

  it("legt dieselbe Person nicht doppelt an", async () => {
    db.renter.findFirst.mockResolvedValue({ id: "r0" });
    expect(await apiCreate(p, "renter", { leaseId: "l1", personId: "p1" })).toEqual({ id: "r0", existing: true });
    expect(db.renter.findFirst).toHaveBeenCalledWith({ where: { tenantId: "t1", leaseId: "l1", personId: "p1" }, select: { id: true } });
    expect(db.renter.create).not.toHaveBeenCalled();
  });

  it("löscht nur im eigenen Mandanten", async () => {
    db.renter.deleteMany.mockResolvedValue({ count: 1 });
    expect(await apiDelete(p, "renter", "r1")).toEqual({ id: "r1", deleted: 1 });
    expect(db.renter.deleteMany).toHaveBeenCalledWith({ where: { id: "r1", tenantId: "t1" } });
  });
});

describe("lease mit mehreren Mietern (#118)", () => {
  const lease = { unitId: "un1", startDate: "2026-01-01", rentCold: 500, personCount: 2 };
  const renters = () => db.lease.create.mock.calls[0][0].data.renters.create;

  it("personId allein funktioniert weiter", async () => {
    await apiCreate(p, "lease", { ...lease, personId: "p1" });
    expect(renters()).toEqual([{ tenantId: "t1", personId: "p1" }]);
  });

  it("personIds legt alle Mieter an, ohne Duplikate", async () => {
    db.person.count.mockResolvedValue(2);
    await apiCreate(p, "lease", { ...lease, personId: "p1", personIds: ["p1", "p2"] });
    expect(renters()).toEqual([{ tenantId: "t1", personId: "p1" }, { tenantId: "t1", personId: "p2" }]);
    expect(db.person.count).toHaveBeenCalledWith({ where: { id: { in: ["p1", "p2"] }, tenantId: "t1" } });
  });

  it("lehnt fremde Personen in personIds ab und verlangt mindestens einen Mieter", async () => {
    db.person.count.mockResolvedValue(1);
    await expect(apiCreate(p, "lease", { ...lease, personIds: ["p1", "fremd"] })).rejects.toThrow(/personIds/);
    await expect(apiCreate(p, "lease", lease)).rejects.toThrow(/personId/);
    expect(db.lease.create).not.toHaveBeenCalled();
  });
});

describe("Ticket-PATCH mit Verlauf (#119)", () => {
  const ticket = (reporterId: string | null) => ({
    title: "Heizung", status: "OFFEN", visitAt: null, reporterId, reporter: reporterId ? { email: "m@x.de" } : null,
  });

  it("reporterMessage landet im Verlauf statt als Spalte", async () => {
    db.ticket.findFirst.mockResolvedValue(ticket(null));
    expect(await apiUpdate(p, "ticket", "tk1", { reporterMessage: "Termin folgt" })).toMatchObject({ id: "tk1", updateId: "tu1" });
    expect(db.ticket.updateMany).not.toHaveBeenCalled();
    expect(db.ticketUpdate.create).toHaveBeenCalledWith({
      data: { tenantId: "t1", ticketId: "tk1", status: null, visitAt: null, message: "Termin folgt", author: "API Bot" },
    });
    expect(notifyUsers).not.toHaveBeenCalled();
  });

  it("Statuswechsel benachrichtigt den Melder wie die Oberfläche", async () => {
    db.ticket.findFirst.mockResolvedValue(ticket("rep1"));
    await apiUpdate(p, "ticket", "tk1", { status: "ERLEDIGT" });
    expect(db.ticket.updateMany).toHaveBeenCalledWith({ where: { id: "tk1", tenantId: "t1" }, data: { status: "ERLEDIGT" } });
    expect(db.ticketUpdate.create.mock.calls[0][0].data).toMatchObject({ status: "ERLEDIGT", message: null });
    const n = { title: "Erledigt: Heizung", body: "Neuer Status: L:ERLEDIGT", link: "/portal" };
    expect(notifyUsers).toHaveBeenCalledWith("t1", ["rep1"], n);
    expect(notifyByEmail).toHaveBeenCalledWith("t1", "TICKET_REPORTER", ["m@x.de"], n);
  });

  it("visitAt null sagt den Termin ab", async () => {
    db.ticket.findFirst.mockResolvedValue({ ...ticket("rep1"), visitAt: new Date("2026-03-01T10:00:00Z") });
    await apiUpdate(p, "ticket", "tk1", { visitAt: null });
    expect(db.ticket.updateMany.mock.calls[0][0].data).toEqual({ visitAt: null });
    expect(notifyUsers.mock.calls[0][2].body).toBe("Der Handwerkertermin wurde abgesagt.");
  });

  it("ohne Änderung von Status/Termin/Nachricht kein Verlaufseintrag", async () => {
    db.ticket.findFirst.mockResolvedValue(ticket("rep1"));
    await apiUpdate(p, "ticket", "tk1", { title: "Heizung kalt" });
    expect(db.ticket.updateMany).toHaveBeenCalledWith({ where: { id: "tk1", tenantId: "t1" }, data: { title: "Heizung kalt" } });
    expect(db.ticketUpdate.create).not.toHaveBeenCalled();
  });

  it("fremdes Ticket → 404", async () => {
    db.ticket.findFirst.mockResolvedValue(null);
    await expect(apiUpdate(p, "ticket", "tk9", { reporterMessage: "x" })).rejects.toThrow(/Nicht gefunden/);
    expect(db.ticket.findFirst.mock.calls[0][0].where).toEqual({ id: "tk9", tenantId: "t1" });
  });
});
