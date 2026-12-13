import { expect, it, vi } from "vitest";
import { syncLink } from "./bank-sync";

const db = vi.hoisted(() => ({
  bankLink: { findFirst: vi.fn(), update: vi.fn() },
  charge: { findMany: vi.fn() },
  tenant: { findUnique: vi.fn().mockResolvedValue(null) }, // Teilzahlungs-Regeln: aus
  expenseRule: { findMany: vi.fn().mockResolvedValue([]) }, // keine wiederkehrenden Ausgaben
  payment: { findFirst: vi.fn(), create: vi.fn() },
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
