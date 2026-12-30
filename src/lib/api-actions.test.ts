import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(async () => []), count: vi.fn(async () => 1) });
  return { person: m(), propertyPartner: m(), task: m() };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { actingSession, actAs } from "@/lib/act-as";
import { day, flag, num, pick, ref, refs, rowsOf, runAction, text, type ActionOp } from "@/lib/api-actions";

const p = { userId: "u1", tenantId: "t1", role: "VERWALTER" as const, name: "V" };
const calls: Record<string, unknown[]>[] = [];
const op = (o: Partial<ActionOp>): ActionOp => ({
  description: "", params: {}, run: async (fd) => { calls.push(Object.fromEntries([...new Set(fd.keys())].map((k) => [k, fd.getAll(k)]))); return { ok: true }; }, ...o,
});
beforeEach(() => { vi.clearAllMocks(); calls.length = 0; db.person.count.mockResolvedValue(1); });

describe("runAction", () => {
  it("übersetzt Zahl, Datum, Ja/Nein und Listen", async () => {
    await runAction(p, op({ params: { a: num(), d: day(), on: flag("", "on"), off: flag("", "true", "false"), ids: refs("Person") } }), { a: 512.125, d: "2026-01-31", on: false, off: false, ids: ["x", "y"] }).catch(() => {});
    db.person.count.mockResolvedValue(2);
    await runAction(p, op({ params: { a: num(), d: day(), on: flag("", "on"), off: flag("", "true", "false"), ids: refs("Person") } }), { a: 512.125, d: "2026-01-31", on: false, off: false, ids: ["x", "y"] });
    expect(calls).toEqual([{ a: ["512.1250"], d: ["2026-01-31"], off: ["false"], ids: ["x", "y"] }]);
  });
  it.each([[{ d: "2026-02-30" }, /d: Datum/], [{ a: "abc" }, /a: Zahl/], [{ k: "Z" }, /k: eines von A, B/], [{}, /n erforderlich/]])("lehnt %j ab", async (args, msg) => {
    await expect(runAction(p, op({ params: { a: num(), d: day(), k: pick(["A", "B"]), n: text() }, required: ["n"] }), { ...(Object.keys(args).length ? { n: "x" } : {}), ...args })).rejects.toThrow(msg);
    expect(calls).toHaveLength(0);
  });
  it("fremde oder unbekannte IDs: 404, Aktion läuft nicht", async () => {
    db.person.count.mockResolvedValue(0);
    await expect(runAction(p, op({ params: { personId: ref("Person") } }), { personId: "fremd" })).rejects.toMatchObject({ status: 404 });
    expect(db.person.count).toHaveBeenCalledWith({ where: { AND: [{ tenantId: "t1" }, {}, { id: { in: ["fremd"] } }] } });
    expect(calls).toHaveLength(0);
  });
  it("übernimmt ausgelassene Felder aus dem Bestand, null leert", async () => {
    db.propertyPartner.count.mockResolvedValue(1);
    db.propertyPartner.findFirst.mockResolvedValue({ id: "1", share: 20, note: "alt", validFrom: new Date("2020-01-01") });
    const o = op({ params: { id: ref("PropertyPartner"), share: num(), note: text(), validFrom: day() }, merge: { model: "PropertyPartner" } });
    await runAction(p, o, { id: "1", note: "neu" });
    await runAction(p, o, { id: "1", validFrom: null });
    expect(calls).toEqual([{ id: ["1"], share: ["20"], note: ["neu"], validFrom: ["2020-01-01"] }, { id: ["1"], share: ["20"], note: ["alt"], validFrom: [""] }]);
  });
  it("genau eines von mehreren", async () => {
    const o = op({ params: { a: text(), b: text() }, oneOf: [["a", "b"]] });
    await expect(runAction(p, o, {})).rejects.toThrow("a oder b erforderlich");
    await expect(runAction(p, o, { a: "1", b: "2" })).rejects.toThrow("Nur eines angeben");
  });
  it("passt der Zustand nicht: 409 statt stiller Erfolg", async () => {
    db.task.count.mockResolvedValue(0);
    await expect(runAction(p, op({ params: { id: text() }, must: [{ model: "Task", ids: (a) => a.id, where: { done: false }, error: "schon erledigt" }] }), { id: "1" })).rejects.toMatchObject({ status: 409, message: "schon erledigt" });
  });
  it("Fehler, Rückfrage und Weiterleitung der Aktion", async () => {
    const run = (r: () => unknown) => runAction(p, op({ run: async () => r() }), {});
    const to = (url: string) => () => { throw Object.assign(new Error("x"), { digest: `NEXT_REDIRECT;push;${url};307;` }); };
    await expect(run(() => ({ error: "Vertrag nicht gefunden" }))).rejects.toMatchObject({ status: 404 });
    await expect(run(() => ({ error: "" }))).rejects.toMatchObject({ status: 400 });
    await expect(run(() => ({ error: "Sicher?", confirm: "resend" }))).rejects.toMatchObject({ status: 409 });
    await expect(run(to("/"))).rejects.toMatchObject({ status: 403 });
    await expect(run(to("/login"))).rejects.toMatchObject({ status: 401 });
    await expect(run(to("/de/tenant-changes/abc?x=1"))).resolves.toEqual({ ok: true, id: "abc" });
  });
  it("läuft als Benutzer des Tokens, nie als Instanz-Admin", async () => {
    let seen: unknown;
    await runAction(p, op({ run: async () => { seen = actingSession()?.user; } }), {});
    expect(seen).toMatchObject({ id: "u1", tenantId: "t1", role: "VERWALTER", superAdmin: false });
    expect(actingSession()).toBeUndefined();
  });
});

it("gleichzeitige Aufrufe sehen je ihren Benutzer", async () => {
  const who = (id: string, ms: number) => actAs({ ...p, userId: id }, async () => { await new Promise((r) => setTimeout(r, ms)); return actingSession()?.user?.id; });
  expect(await Promise.all([who("a", 15), who("b", 5)])).toEqual(["a", "b"]);
});

it("rowsOf meldet unbekannte Felder", () => {
  expect(rowsOf('[{"a":1}]', "rows", ["a"])).toEqual([{ a: 1 }]);
  expect(() => rowsOf([{ b: 1 }], "rows", ["a"])).toThrow(/unbekannt b/);
});
