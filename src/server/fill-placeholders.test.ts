import { describe, it, expect, vi, beforeEach } from "vitest";

// Platzhalter je Brief (#130) mit Begrüßung für alle Empfänger und Form des Mandanten (#170)
const db = vi.hoisted(() => ({ person: { findFirst: vi.fn(), findMany: vi.fn() }, tenant: { findUnique: vi.fn() } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const { fillPersonPlaceholders, greetingPreview, tenantGreeting } = await import("./letters");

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
    expect(r.greeting).toBe("Liebe Frau Alt");
    expect(db.person.findMany).not.toHaveBeenCalled();
  });

  it("ohne Person keine Begrüßung", async () => {
    expect(await fillPersonPlaceholders("t1", null, "S", "B")).toEqual({ subject: "S", body: "B", greeting: "" });
  });
});

describe("greetingPreview – Beispiel und fehlende Anrede im Dialog", () => {
  it("persönlich ohne Anrede: „Hallo Vorname Nachname“ und die Person als fehlend gemeldet", async () => {
    db.person.findMany.mockResolvedValue([{ id: "max", firstName: "Max", lastName: "Schneider", salutation: null }]);
    db.tenant.findUnique.mockResolvedValue({ greetingStyle: "NEUTRAL", greetingCustom: null });
    const r = await greetingPreview("t1", { personId: "max" }, { style: "PERSONAL" });
    expect(r).toEqual({ sample: "Hallo Max Schneider", letters: 1, missing: ["Max Schneider"] });
    expect(db.person.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["max"] }, tenantId: "t1" } }));
  });

  it("ohne Form je Brief gilt der Mandanten-Standard, auch neutral meldet fehlende Anrede", async () => {
    db.person.findMany.mockResolvedValue([{ id: "max", firstName: "Max", lastName: "Schneider", salutation: null }]);
    db.tenant.findUnique.mockResolvedValue({ greetingStyle: "NEUTRAL", greetingCustom: null });
    expect(await greetingPreview("t1", { personId: "max" }, { style: null })).toEqual({ sample: "Guten Tag Max Schneider", letters: 1, missing: ["Max Schneider"] });
  });

  it("ohne Auswahl keine Abfrage", async () => {
    expect(await greetingPreview("t1", {}, { style: "FORMAL" })).toEqual({ sample: "", letters: 0, missing: [] });
    expect(db.person.findMany).not.toHaveBeenCalled();
  });
});

describe("tenantGreeting – feste Texte (Mahnung, Mieterhöhung, Wohnungsgeberbestätigung)", () => {
  it("Form des Mandanten, mit Anrede ohne Vornamen", async () => {
    db.tenant.findUnique.mockResolvedValue({ greetingStyle: "FORMAL", greetingCustom: null });
    expect(await tenantGreeting("t1", [
      { firstName: "Erika", lastName: "Mustermann", salutation: "FRAU" },
      { firstName: "Max", lastName: "Schneider", salutation: null },
    ])).toBe("Sehr geehrte Frau Mustermann, guten Tag Max Schneider");
  });

  it("ohne Mieter neutral ohne Namen und ohne Abfrage", async () => {
    expect(await tenantGreeting("t1", [])).toBe("Guten Tag");
    expect(db.tenant.findUnique).not.toHaveBeenCalled();
  });
});
