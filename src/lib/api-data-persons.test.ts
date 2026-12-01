import { describe, it, expect, vi } from "vitest";

const findMany = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { person: { findMany } } }));
const { listPersons, phoneMatches } = await import("./api-data");

describe("phoneMatches (#119)", () => {
  it("ignoriert Leerzeichen und Landes-/Ortsvorwahl-Präfix", () => {
    expect(phoneMatches("+49 151 2345678", "0151 2345678")).toBe(true);
    expect(phoneMatches("0151/2345678", "+49 (151) 234-5678")).toBe(true);
    expect(phoneMatches("0049 151 2345678", "+49 151 2345678")).toBe(true);
  });

  it("andere Nummern und zu kurze Fragmente passen nicht", () => {
    expect(phoneMatches("+49 151 2345678", "0151 2345679")).toBe(false);
    expect(phoneMatches("+49 151 2345678", "78")).toBe(false);
    expect(phoneMatches("+49 151 2345678", null)).toBe(false);
  });
});

describe("listPersons-Filter (#119)", () => {
  const rows = [
    { id: "a", firstName: "A", lastName: "A", email: "a@x.de", phone: "0151 2345678", type: "MIETER" },
    { id: "b", firstName: "B", lastName: "B", email: null, phone: "+49 30 1234567", type: "MIETER" },
  ];

  it("ohne Filter alle Personen des Mandanten", async () => {
    findMany.mockResolvedValue(rows);
    expect((await listPersons("t1")).map((r) => r.id)).toEqual(["a", "b"]);
    expect(findMany.mock.calls[0][0].where).toEqual({ tenantId: "t1" });
  });

  it("phone findet die Person in beiden Schreibweisen", async () => {
    findMany.mockResolvedValue(rows);
    expect((await listPersons("t1", { phone: "+49 151 2345678" })).map((r) => r.id)).toEqual(["a"]);
    expect((await listPersons("t1", { phone: "030 1234567" })).map((r) => r.id)).toEqual(["b"]);
  });

  it("email filtert in der Datenbank, ohne Groß-/Kleinschreibung", async () => {
    findMany.mockResolvedValue([rows[0]]);
    await listPersons("t1", { email: " A@X.de " });
    expect(findMany.mock.calls.at(-1)![0].where).toEqual({ tenantId: "t1", email: { equals: "A@X.de", mode: "insensitive" } });
  });
});
