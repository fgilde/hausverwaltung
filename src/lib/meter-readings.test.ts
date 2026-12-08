import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const meters: { id: string }[] = [];
let same: { id: string; value: number } | null = null;
const created: unknown[] = [];
vi.mock("@/lib/prisma", () => ({
  prisma: {
    meter: { findMany: vi.fn(async () => meters) },
    meterReading: {
      findFirst: vi.fn(async () => same),
      create: vi.fn(async ({ data }: { data: unknown }) => (created.push(data), { id: "r-new" })),
    },
  },
}));
const { parseDay, parseReason, recordReading } = await import("./meter-readings");

describe("parseDay / parseReason (#146)", () => {
  it("ISO und deutsches Datum, ungültige Tage abgelehnt", () => {
    expect(parseDay("2026-12-31")?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
    expect(parseDay("2026-12-31T08:15:00Z")?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
    expect(parseDay("31.12.2026")?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
    expect(parseDay("1.2.26")?.toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(parseDay("31.02.2026")).toBeNull();
    expect(parseDay("gestern")).toBeNull();
  });

  it("Grund als Code oder Wort", () => {
    expect(parseReason("Mieterwechsel")).toBe("MIETERWECHSEL");
    expect(parseReason("ZAEHLERTAUSCH")).toBe("ZAEHLERTAUSCH");
    expect(parseReason("")).toBeNull();
    expect(parseReason("irgendwas")).toBeUndefined();
  });
});

describe("recordReading (#146)", () => {
  beforeEach(() => {
    meters.length = 0;
    created.length = 0;
    same = null;
  });

  it("legt die Ablesung am gefundenen Zähler an", async () => {
    meters.push({ id: "m1" });
    const r = await recordReading("t1", { meter: "WZ-1", date: "31.12.2026", value: "1234,5", reason: "Jahresablesung" });
    expect(r).toEqual({ ok: true, id: "r-new", meterId: "m1" });
    expect(created[0]).toMatchObject({ tenantId: "t1", meterId: "m1", value: 1234.5, reason: "JAHRESABLESUNG" });
  });

  it("unbekannt, mehrdeutig, ungültig", async () => {
    expect(await recordReading("t1", { meter: "X", date: "2026-12-31", value: 1 })).toMatchObject({ ok: false, code: "meterNotFound" });
    meters.push({ id: "m1" }, { id: "m2" });
    expect(await recordReading("t1", { meter: "X", date: "2026-12-31", value: 1 })).toMatchObject({ ok: false, code: "meterAmbiguous" });
    expect(await recordReading("t1", { meter: "X", date: "2026-12-31", value: -1 })).toMatchObject({ ok: false, code: "invalid", field: "value" });
    expect(await recordReading("t1", { meter: "", date: "2026-12-31", value: 1 })).toMatchObject({ ok: false, code: "required", field: "meter" });
    expect(created).toHaveLength(0);
  });

  it("gleicher Tag + Stand: Duplikat ohne Neuanlage, anderer Stand: Konflikt", async () => {
    meters.push({ id: "m1" });
    same = { id: "r-old", value: 100 };
    expect(await recordReading("t1", { meter: "WZ-1", date: "2026-12-31", value: 100 })).toEqual({ ok: true, id: "r-old", meterId: "m1", duplicate: true });
    expect(await recordReading("t1", { meter: "WZ-1", date: "2026-12-31", value: 101 })).toMatchObject({ ok: false, code: "conflict" });
    expect(created).toHaveLength(0);
  });
});
