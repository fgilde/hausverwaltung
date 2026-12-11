import { describe, it, expect, vi, beforeEach } from "vitest";

// Platzhalter je Brief (#130) mit Begrüßung für alle Empfänger und Form des Mandanten (#170)
const db = vi.hoisted(() => ({ person: { findFirst: vi.fn(), findMany: vi.fn() } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const { fillPersonPlaceholders } = await import("./letters");

const anna = {
  firstName: "Anna", lastName: "Alt", salutation: "FRAU",
  tenant: { currency: "EUR", greetingStyle: "FORMAL", greetingCustom: null },
  renters: [], owners: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  db.person.findFirst.mockResolvedValue(anna);
  db.person.findMany.mockResolvedValue([{ id: "bert", firstName: "Bert", lastName: "Alt", salutation: "HERR" }]);
});

describe("fillPersonPlaceholders – Begrüßung", () => {
  it("Form des Mandanten, alle Mieter des Vertrags, Namen im HTML maskiert", async () => {
    const r = await fillPersonPlaceholders("t1", "anna", "Hinweis", "<p>{{mieter.anrede}},</p>", { personIds: ["anna", "bert"] });
    expect(r.greeting).toBe("Sehr geehrte Frau Alt, sehr geehrter Herr Alt");
    expect(r.body).toBe("<p>Sehr geehrte Frau Alt, sehr geehrter Herr Alt,</p>");
    expect(db.person.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["bert"] }, tenantId: "t1" } }));
  });

  it("Form je Brief überschreibt den Mandanten-Standard, eine Person ohne weitere Abfrage", async () => {
    const r = await fillPersonPlaceholders("t1", "anna", "S", "<p>x</p>", { style: "PERSONAL" });
    expect(r.greeting).toBe("Liebe Anna");
    expect(db.person.findMany).not.toHaveBeenCalled();
  });

  it("ohne Person keine Begrüßung", async () => {
    expect(await fillPersonPlaceholders("t1", null, "S", "B")).toEqual({ subject: "S", body: "B", greeting: "" });
  });
});
