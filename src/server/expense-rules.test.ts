import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => {
  const fns = () => ({ findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn(), update: vi.fn(), count: vi.fn().mockResolvedValue(0) });
  const db = {
    expenseRule: fns(), payment: fns(), costEntry: fns(), statementRun: fns(), property: fns(), costBooking: fns(), $queryRaw: vi.fn(),
    $transaction: vi.fn(async (f: (tx: unknown) => Promise<unknown>): Promise<unknown> => f(db)),
  };
  return { db };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/server/cost-types", () => ({
  resolveAccountDefault: async (_t: string, _p: string, choice: string) => ({ method: choice === "type:WASSER" ? "PERSONS" : "AREA", umlagefaehig: "true" }),
}));
import { applyExpenseRulesDetailed } from "@/server/expense-rules";

const part = (costType: string, amount: number, unitId: string | null = null) => ({ costType, amount, unitId, accountId: null });
const rule = (parts: unknown[], expectedAmount: number | null = 120) => ({
  id: "r1", name: "Versorger", active: true, propertyId: "h1", property: { billingStartMonth: 1 }, costType: "WASSER", accountId: null, method: "AREA", keyFromAccount: true,
  umlagefaehig: true, matchIban: null, matchName: null, matchText: "4711", expectedAmount, tolerancePct: null, contractId: null, provisional: false, parts,
});
const pay = (amount: number) => ({ id: "p1", date: new Date("2026-03-05T00:00:00Z"), amount, direction: "AUSGANG", reference: "Vertrag 4711", counterparty: null, counterpartyIban: null, reviewedAt: null });

beforeEach(() => {
  vi.clearAllMocks();
  db.property.findMany.mockResolvedValue([{ id: "h1", billingStartMonth: 1 }]);
});

describe("Regel mit Aufteilung", () => {
  it("bucht bei genau passendem Betrag jeden Teil auf sein Konto", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([part("WASSER", 100), part("BELEUCHTUNG", 20)])]);
    db.payment.findMany.mockResolvedValue([pay(120)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 1, deviations: 0 });
    const rows = db.costEntry.create.mock.calls.map(([x]) => x.data);
    expect(rows.map((x) => [x.type, x.amount, x.method, x.year])).toEqual([["WASSER", 100, "PERSONS", 2026], ["BELEUCHTUNG", 20, "AREA", 2026]]);
    expect(rows.every((x) => !x.paymentId && x.bookings.create[0].paymentId === "p1" && x.bookings.create[0].amount === x.amount)).toBe(true);
    expect(db.payment.update.mock.calls[0][0].data).toMatchObject({ expenseRuleId: "r1", autoAssigned: true, expectedAmount: null });
  });

  it("bucht bei abweichendem Betrag nichts und meldet ihn", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([part("WASSER", 100), part("BELEUCHTUNG", 20)])]);
    db.payment.findMany.mockResolvedValue([pay(121)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 0, deviations: 1 });
    expect(db.costEntry.create).not.toHaveBeenCalled();
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { expectedAmount: 120 } });
  });

  it("ein Teil mit Wohnung: ganzer Betrag nur auf diese Wohnung", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([part("INSTANDHALTUNG", 120, "u1")])]);
    db.payment.findMany.mockResolvedValue([pay(122)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 1, deviations: 0 });
    expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ paymentId: "p1", amount: 122, method: "CUSTOM", unitShares: { create: [{ unitId: "u1", value: 122 }] } });
  });

  it("ohne erwarteten Betrag wird jeder Betrag gebucht", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([], null)]);
    db.payment.findMany.mockResolvedValue([pay(17.35)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 1, deviations: 0 });
    expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ amount: 17.35, paymentId: "p1" });
  });

  it("übergeht schon gebuchte Umsätze", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([])]);
    await applyExpenseRulesDetailed("t1", new Date(0));
    expect(db.payment.findMany.mock.calls[0][0].where).toMatchObject({ costEntry: null, costBookings: { none: {} }, transferAccountId: null, partnerEntry: null });
  });

  it("nicht umlagefähig an der Regel gewinnt gegen das Konto, mit und ohne Wohnung", async () => {
    for (const parts of [[], [part("WASSER", 80, "u1")]]) {
      db.costEntry.create.mockClear();
      db.expenseRule.findMany.mockResolvedValue([{ ...rule(parts, null), umlagefaehig: false }]);
      db.payment.findMany.mockResolvedValue([pay(80)]);
      await applyExpenseRulesDetailed("t1", new Date(0));
      expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ umlagefaehig: false });
    }
  });

  it("übernimmt nur wirklich von Hand erfasste Positionen, nicht den Teil einer anderen Zahlung", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([], null)]);
    db.payment.findMany.mockResolvedValue([pay(100)]);
    await applyExpenseRulesDetailed("t1", new Date(0));
    expect(db.costEntry.findFirst.mock.calls[0][0].where).toMatchObject({ paymentId: null, bookings: { none: {} }, partnerEntry: null });
  });

  it("bucht nicht, wenn ein anderer Lauf schneller war", async () => {
    db.expenseRule.findMany.mockResolvedValue([rule([part("WASSER", 100), part("BELEUCHTUNG", 20)])]);
    db.payment.findMany.mockResolvedValue([pay(120)]);
    db.costBooking.count.mockResolvedValueOnce(2);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 0, deviations: 0 });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });
});

describe("Regel nur für ein Haus (Objekt mit mehreren Häusern)", () => {
  it("einfache Regel: Kostenposition nur für dieses Gebäude", async () => {
    db.expenseRule.findMany.mockResolvedValue([{ ...rule([], null), buildingId: "haus2" }]);
    db.payment.findMany.mockResolvedValue([pay(80)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 1, deviations: 0 });
    expect(db.costEntry.findFirst.mock.calls[0][0].where).toMatchObject({ propertyId: "h1", buildingId: "haus2" });
    expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ buildingId: "haus2", amount: 80, paymentId: "p1" });
  });

  it("Aufteilung: Teile ohne Wohnung bekommen das Gebäude, Teile mit Wohnung nicht", async () => {
    db.expenseRule.findMany.mockResolvedValue([{ ...rule([part("WASSER", 100), part("INSTANDHALTUNG", 20, "u1")]), buildingId: "haus2" }]);
    db.payment.findMany.mockResolvedValue([pay(120)]);
    expect(await applyExpenseRulesDetailed("t1", new Date(0))).toEqual({ applied: 1, deviations: 0 });
    const rows = db.costEntry.create.mock.calls.map(([x]) => x.data);
    expect(rows.map((x) => [x.type, x.buildingId])).toEqual([["WASSER", "haus2"], ["INSTANDHALTUNG", null]]);
  });
});
