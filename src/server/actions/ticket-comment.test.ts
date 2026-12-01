import { describe, it, expect, vi, beforeEach } from "vitest";

// Kommentar zum Ticket aus der Verwaltung (Verlauf im Admin-Bereich)
const db = vi.hoisted(() => ({ ticket: { findFirst: vi.fn() } }));
const record = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ requireWriter: async () => ({ id: "u1", tenantId: "t1", name: "Vera Verwalterin" }) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/ticket-history", () => ({ recordTicketUpdate: record }));

import { addTicketComment } from "./maintenance";

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(o).forEach(([k, v]) => fd.set(k, v));
  return fd;
};

describe("addTicketComment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.ticket.findFirst.mockResolvedValue({ id: "tk1", title: "Heizung", reporterId: "rep", reporter: { email: "m@x.de" } });
  });

  it("schreibt den Kommentar mit dem Benutzer als Autor, ohne Benachrichtigung", async () => {
    expect(await addTicketComment({}, form({ id: "tk1", message: " Handwerker kommt Montag " }))).toEqual({ ok: true });
    expect(db.ticket.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "tk1", tenantId: "t1" } }));
    expect(record).toHaveBeenCalledWith("t1", "Vera Verwalterin", expect.objectContaining({ id: "tk1" }), { message: "Handwerker kommt Montag" }, false);
  });

  it("benachrichtigt den Melder nur auf Wunsch", async () => {
    await addTicketComment({}, form({ id: "tk1", message: "Termin steht", notify: "on" }));
    expect(record.mock.calls[0][4]).toBe(true);
  });

  it("lehnt leere Nachricht und fremde Tickets ab", async () => {
    expect((await addTicketComment({}, form({ id: "tk1", message: "  " }))).error).toBeTruthy();
    db.ticket.findFirst.mockResolvedValue(null);
    expect((await addTicketComment({}, form({ id: "fremd", message: "x" }))).error).toBeTruthy();
    expect(record).not.toHaveBeenCalled();
  });
});
