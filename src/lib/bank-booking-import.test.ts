import { beforeEach, expect, it, vi } from "vitest";
import { importCamtStatement } from "./bank-booking";

const db = vi.hoisted(() => ({
  account: { findFirst: vi.fn() },
  payment: { findMany: vi.fn(), create: vi.fn() },
  charge: { findMany: vi.fn() },
}));
const getTenantCurrency = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/tenant-currency", () => ({ getTenantCurrency }));

const camt = (...amts: string[]) => `<Document><BkToCstmrStmt><Stmt>
  <Acct><Ccy>CZK</Ccy></Acct>
  ${amts.map((a, i) => `<Ntry>${a}<CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-2${i}</Dt></BookgDt></Ntry>`).join("")}
</Stmt></BkToCstmrStmt></Document>`;

beforeEach(() => {
  vi.clearAllMocks();
  db.payment.findMany.mockResolvedValue([]);
  db.charge.findMany.mockResolvedValue([]);
});

it("imports a CZK statement into a CZK ledger", async () => {
  getTenantCurrency.mockResolvedValue("CZK");
  const r = await importCamtStatement("tenant", null, camt(`<Amt Ccy="CZK">8000.00</Amt>`, `<Amt>500.00</Amt>`));
  expect(r).toEqual({ imported: 2, skipped: 0, matched: 0 });
  expect(db.payment.create).toHaveBeenCalledTimes(2);
});

it("rejects the whole statement and names the foreign currency", async () => {
  getTenantCurrency.mockResolvedValue("CZK");
  const r = await importCamtStatement("tenant", null, camt(`<Amt Ccy="CZK">8000.00</Amt>`, `<Amt Ccy="EUR">320.00</Amt>`));
  expect(r).toEqual({ error: expect.stringContaining("EUR") });
  expect(r).toEqual({ error: expect.stringContaining("CZK") });
  expect(db.payment.create).not.toHaveBeenCalled();
});

it("rejects a CZK statement in an EUR ledger", async () => {
  getTenantCurrency.mockResolvedValue("EUR");
  const r = await importCamtStatement("tenant", null, camt(`<Amt Ccy="CZK">8000.00</Amt>`));
  expect(r).toEqual({ error: expect.stringContaining("CZK") });
  expect(db.payment.create).not.toHaveBeenCalled();
});
