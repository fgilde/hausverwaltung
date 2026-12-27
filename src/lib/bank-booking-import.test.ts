import { beforeEach, expect, it, vi } from "vitest";
import { importCamtStatement } from "./bank-booking";

const db = vi.hoisted(() => ({
  account: { findFirst: vi.fn() },
  payment: { findMany: vi.fn(), create: vi.fn() },
  charge: { findMany: vi.fn() },
  tenant: { findUnique: vi.fn().mockResolvedValue(null) }, // Teilzahlungs-Regeln: aus
  expenseRule: { findMany: vi.fn().mockResolvedValue([]) }, // keine wiederkehrenden Ausgaben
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

it("imports a UAH statement into a UAH ledger and rejects it in an EUR ledger", async () => {
  getTenantCurrency.mockResolvedValue("UAH");
  expect(await importCamtStatement("tenant", null, camt(`<Amt Ccy="UAH">8000.00</Amt>`))).toEqual({ imported: 1, skipped: 0, matched: 0 });
  getTenantCurrency.mockResolvedValue("EUR");
  expect(await importCamtStatement("tenant", null, camt(`<Amt Ccy="UAH">8000.00</Amt>`))).toEqual({ error: expect.stringContaining("UAH") });
  expect(db.payment.create).toHaveBeenCalledTimes(1);
});

it("speichert die Bankreferenz (AcctSvcrRef) als externalId und überspringt sie beim zweiten Import (#136)", async () => {
  getTenantCurrency.mockResolvedValue("CZK");
  const xml = camt(`<Amt>500.00</Amt><AcctSvcrRef>REF-1</AcctSvcrRef>`);
  db.account.findFirst.mockResolvedValue({ id: "acc" });
  await importCamtStatement("tenant", "acc", xml);
  expect(db.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ externalId: "camt:acc:REF-1" }) });
  db.payment.findMany.mockResolvedValue([
    { date: new Date("2026-11-20"), amount: 500, direction: "EINGANG", reference: null, externalId: "camt:acc:REF-1", splits: [] },
  ]);
  vi.clearAllMocks();
  expect(await importCamtStatement("tenant", "acc", xml)).toEqual({ imported: 0, skipped: 1, matched: 0 });
});
