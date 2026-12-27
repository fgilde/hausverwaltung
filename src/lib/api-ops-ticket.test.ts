import { describe, it, expect, vi, beforeEach } from "vitest";

// Operation add_ticket_update (#119)
const db = {
  ticket: { findFirst: vi.fn(), updateMany: vi.fn() },
  ticketUpdate: { create: vi.fn() },
};
const notifyUsers = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers, notifyByEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("@/server/outbox", () => ({ deliverEmail: vi.fn() }));
vi.mock("@/lib/bank-booking", () => ({ importCamtStatement: vi.fn() }));
vi.mock("@/lib/adapters/erechnung", () => ({ invoiceCurrency: vi.fn(), isEInvoice: vi.fn(), parseEInvoice: vi.fn() }));
vi.mock("server-only", () => ({}));
const { runOperation } = await import("./api-ops");

const p = { userId: "u1", tenantId: "t1", role: "VERWALTER" as const, name: "Voice Agent" };

beforeEach(() => {
  vi.clearAllMocks();
  db.ticket.findFirst.mockResolvedValue({ title: "Wasserschaden", status: "OFFEN", visitAt: null, reporterId: "rep1", reporter: { email: "" } });
  db.ticket.updateMany.mockResolvedValue({ count: 1 });
  db.ticketUpdate.create.mockResolvedValue({ id: "tu1" });
});

describe("add_ticket_update (#119)", () => {
  it("schreibt Kommentar mit API-Benutzer als Autor und benachrichtigt den Melder", async () => {
    expect(await runOperation(p, "add_ticket_update", { ticketId: "tk1", message: "Handwerker kommt", status: "IN_ARBEIT" }))
      .toMatchObject({ id: "tk1", updateId: "tu1" });
    expect(db.ticket.updateMany).toHaveBeenCalledWith({ where: { id: "tk1", tenantId: "t1" }, data: { status: "IN_ARBEIT" } });
    expect(db.ticketUpdate.create.mock.calls[0][0].data).toMatchObject({ status: "IN_ARBEIT", message: "Handwerker kommt", author: "Voice Agent" });
    expect(notifyUsers).toHaveBeenCalledWith("t1", ["rep1"], expect.objectContaining({ body: "Neuer Status: IN_ARBEIT\n\nHandwerker kommt" }));
  });

  it("notifyReporter false unterdrückt die Benachrichtigung", async () => {
    await runOperation(p, "add_ticket_update", { ticketId: "tk1", message: "intern", notifyReporter: false });
    expect(db.ticketUpdate.create).toHaveBeenCalled();
    expect(notifyUsers).not.toHaveBeenCalled();
  });

  it("verlangt ticketId und message, prüft den Status", async () => {
    await expect(runOperation(p, "add_ticket_update", { ticketId: "tk1" })).rejects.toThrow(/message/);
    await expect(runOperation(p, "add_ticket_update", { ticketId: "tk1", message: "x", status: "KAPUTT" })).rejects.toThrow();
    expect(db.ticketUpdate.create).not.toHaveBeenCalled();
  });
});
