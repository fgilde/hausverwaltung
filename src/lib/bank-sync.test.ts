import { expect, it, vi } from "vitest";
import { syncLink } from "./bank-sync";

const db = vi.hoisted(() => ({
  bankLink: { findFirst: vi.fn(), update: vi.fn() },
  charge: { findMany: vi.fn() },
  tenant: { findUnique: vi.fn().mockResolvedValue(null) }, // Teilzahlungs-Regeln: aus
  expenseRule: { findMany: vi.fn().mockResolvedValue([]) }, // keine wiederkehrenden Ausgaben
  payment: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), create: vi.fn() },
}));
const getTenantCurrency = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/tenant-currency", () => ({ getTenantCurrency }));
vi.mock("@/lib/adapters/enablebanking", async (original) => ({
  ...await original<typeof import("./adapters/enablebanking")>(),
  getTransactions: async () => ["EUR", "USD", "CZK", undefined].map((currency, i) => ({
    booking_date: "2026-11-28",
    transaction_amount: { amount: String(i + 1), currency },
  })),
  getBalances: async () => [],
}));

it.each([
  { currency: "EUR", amounts: [1, 4] },
  { currency: "CZK", amounts: [3] },
])("finishes a mixed-currency sync for a $currency ledger", async ({ currency, amounts }) => {
  vi.clearAllMocks();
  getTenantCurrency.mockResolvedValue(currency);
  db.bankLink.findFirst.mockResolvedValue({ id: "link", accountId: "account", accountUid: "uid" });
  db.charge.findMany.mockResolvedValue([]);
  const result = await syncLink("tenant", "link", { applicationId: "test", privateKeyPem: "" });

  expect(db.payment.create.mock.calls.map(([arg]) => arg.data.amount)).toEqual(amounts);
  expect(result).toEqual({ imported: amounts.length, matched: 0, skippedCurrency: 4 - amounts.length });
  expect(db.bankLink.update).toHaveBeenCalledWith({ where: { id: "link" }, data: { lastSyncAt: expect.any(Date) } });
});

it("skips bookings already imported another way (same day, amount, direction), counted", async () => {
  vi.clearAllMocks();
  getTenantCurrency.mockResolvedValue("EUR");
  db.bankLink.findFirst.mockResolvedValue({ id: "link", accountId: "account", accountUid: "uid" });
  db.charge.findMany.mockResolvedValue([]);
  // Altimport: 1 € (zweimal gebucht? nein, einmal) und 4 € am selben Tag, Text anders formatiert
  db.payment.findMany.mockResolvedValueOnce([
    { date: new Date("2026-11-28T00:00:00Z"), amount: 1, direction: "AUSGANG", splits: [] },
    { date: new Date("2026-11-28T00:00:00Z"), amount: 3, direction: "AUSGANG", splits: [{ amount: 1 }] },
  ]);
  const result = await syncLink("tenant", "link", { applicationId: "test", privateKeyPem: "" });
  // 1 € schon da; 4 € = 3 € + Teilbetrag 1 € schon da → nichts neu
  expect(db.payment.create).not.toHaveBeenCalled();
  expect(result).toEqual({ imported: 0, matched: 0, skippedCurrency: 2 });
  expect(db.payment.findMany.mock.calls[0][0].where.NOT).toEqual({ externalId: { startsWith: "eb:" } });
});
