import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ payment: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() }, tenant: { findFirst: vi.fn() } }));
const list = vi.hoisted(() => ({ listPayments: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-data", () => list);

import { buildWhere, getRecord, listRecords, readList } from "@/lib/api-read";

const p = { userId: "u1", tenantId: "t1", role: "VERWALTER" as const, name: "V" }, admin = { ...p, role: "ADMIN" as const };
const and = (model: string, a: Record<string, unknown>) => (buildWhere(p, model, a) as { AND: unknown[] }).AND;
beforeEach(() => vi.clearAllMocks());

describe("buildWhere", () => {
  it("immer mit Mandant, auch gegen einen Filter darauf", () => {
    expect(and("Payment", {})).toEqual([{ tenantId: "t1" }]);
    expect(() => and("Payment", { filter: { tenantId: "t2" } })).toThrow(/unbekanntes Feld/);
    expect(and("AllocationKeyValue", {})).toEqual([{ key: { tenantId: "t1" } }]);
  });
  it("Zeitraum schließt den letzten Tag ein", () => expect(and("Payment", { from: "2026-01-01", to: "2026-01-31" })[1]).toEqual({ date: { gte: new Date("2026-01-01"), lt: new Date("2026-02-01") } }));
  it("Beziehungen, Listen, null und Textsuche", () => {
    expect(and("Payment", { filter: '{"direction":["EINGANG"],"chargeId":null,"reference":{"contains":"Miete"},"account.name":"X"}' }).slice(1)).toEqual([
      { direction: { in: ["EINGANG"] } }, { chargeId: null }, { reference: { contains: "Miete", mode: "insensitive" } }, { account: { is: { name: "X" } } },
    ]);
  });
  it.each([{ filter: { quatsch: 1 } }, { filter: "{kaputt" }, { filter: { amount: "viel" } }, { filter: { amount: null } }, { from: "gestern" }, { filter: { date: { ab: 1 } } }])("lehnt %j ab", (a) => expect(() => and("Payment", a)).toThrow());
  it("kommt nicht über Beziehungen an Gesperrtes", () => {
    expect(() => and("Notification", { filter: { "user.passwordHash": "x" } })).toThrow();
    expect(() => buildWhere(admin, "User", { filter: { "apiTokens.name": "x" } })).toThrow(/unbekannte Beziehung/);
    expect(() => buildWhere(admin, "User", { filter: { passwordHash: { contains: "a" } } })).toThrow(/unbekanntes Feld/);
  });
});

describe("Listen", () => {
  it("unbekannte Parameter und Tabellen", async () => {
    await expect(listRecords(p, "payment", { foo: 1 })).rejects.toThrow(/Unbekannte Parameter: foo/);
    await expect(listRecords(p, "api-token")).rejects.toMatchObject({ status: 404 });
    await expect(listRecords(p, "settings")).rejects.toMatchObject({ status: 403 });
    await expect(listRecords(p, "payment", { limit: 0 })).rejects.toMatchObject({ status: 400 });
  });
  it("filtert, ergänzt, sortiert und blättert mit Gesamtzahl", async () => {
    list.listPayments.mockResolvedValue([{ id: "a", amount: 1 }, { id: "b", amount: 3 }, { id: "c", amount: 2 }, { id: "x", amount: 9 }]);
    db.payment.findMany.mockResolvedValue(["a", "b", "c"].map((id) => ({ id, amount: 99, flagNote: id === "b" ? "prüfen" : null })));
    expect(await readList(p, "payments", { sort: "-amount", limit: 2 })).toEqual({ rows: [{ id: "b", amount: 3, flagNote: "prüfen" }, { id: "c", amount: 2 }], total: 3, offset: 0 });
    expect((await readList(p, "payments", {}, 1)).rows).toHaveLength(1);
    expect((await readList(p, "payments", { fields: "amount", offset: 2 })).rows).toEqual([{ id: "c", amount: 2 }]);
  });
  it("Einstellungen zeigen Geheimes nur als gesetzt", async () => {
    db.tenant.findFirst.mockResolvedValue({ name: "V", smtpPassword: "geheim", aiApiKey: null });
    const r = await getRecord(admin, "settings", "");
    expect(r).toMatchObject({ name: "V", smtpPasswordSet: true, aiApiKeySet: false });
    expect(JSON.stringify(r)).not.toContain("geheim");
  });
});
