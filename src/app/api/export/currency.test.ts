import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  tenant: vi.fn(),
  payment: vi.fn(),
  mandate: vi.fn(),
  account: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/letters", () => ({ paymentAccount: db.account }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { tenantId: "house", role: "VERWALTER" } }) }));
vi.mock("@/lib/acting-tenant", () => ({ actingTenantId: async () => "house" }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true }));
vi.mock("@/lib/tenant-currency", () => ({ getTenantCurrency: async () => (await db.tenant()).currency }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  tenant: { findUnique: db.tenant },
  payment: { findMany: db.payment },
  sepaMandate: { findMany: db.mandate },
} }));

import { GET as datev } from "./datev/route";
import { GET as sepa } from "./sepa/route";

describe("EUR-only export routes", () => {
  beforeEach(() => {
    db.payment.mockResolvedValue([]);
    db.mandate.mockResolvedValue([]);
  });
  afterEach(() => vi.resetAllMocks());

  it.each([[datev, "CZK"], [sepa, "CZK"], [datev, "UAH"], [sepa, "UAH"]])("blocks direct export requests for non-EUR ledgers before loading payment data (%#)", async (exportRoute, currency) => {
    db.tenant.mockResolvedValue({ name: "Test", currency });
    const response = await exportRoute();
    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(db.payment).not.toHaveBeenCalled();
    expect(db.mandate).not.toHaveBeenCalled();
  });

  it("keeps the existing EUR download available", async () => {
    db.tenant.mockResolvedValue({ name: "Test", currency: "EUR" });
    const response = await datev();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("SEPA: ohne Gläubiger-ID, Konto oder fällige Posten keine Datei", async () => {
    db.tenant.mockResolvedValue({ name: "Test", currency: "EUR", sepaCreditorId: null });
    expect((await sepa()).status).toBe(409);
    db.tenant.mockResolvedValue({ name: "Test", currency: "EUR", sepaCreditorId: "DE98ZZZ09999999999" });
    db.account.mockResolvedValue(null);
    expect((await sepa()).status).toBe(409);
    db.account.mockResolvedValue({ iban: "DE89370400440532013000" });
    expect((await sepa()).status).toBe(409);
  });

  it("SEPA: zwei Mandate am selben Vertrag ziehen den Betrag nur einmal ein, nur bis zum Einzugstag Fälliges", async () => {
    db.tenant.mockResolvedValue({ name: "Müller & Co", currency: "EUR", sepaCreditorId: "DE98ZZZ09999999999" });
    db.account.mockResolvedValue({ iban: "DE89 3704 0044 0532 0130 00" });
    const lease = { id: "l1", unit: { label: "EG", building: { property: { name: "Haus" } } }, charges: [{ amount: 500, payments: [{ amount: 100 }] }] };
    const mandate = (ref: string) => ({ mandateRef: ref, signedDate: new Date("2025-01-02"), iban: "DE89370400440532013000", person: { firstName: "A", lastName: ref, renters: [{ lease }] } });
    db.mandate.mockResolvedValue([mandate("M1"), mandate("M2")]);
    const xml = await (await sepa()).text();
    expect(xml.match(/<DrctDbtTxInf>/g)).toHaveLength(1);
    expect(xml).toContain('<InstdAmt Ccy="EUR">400.00</InstdAmt>');
    expect(xml).toContain("<DtOfSgntr>2025-01-02</DtOfSgntr>");
    expect(xml).toMatch(/<ReqdColltnDt>\d{4}-\d\d-\d\d</);
    expect(xml).toContain("<Nm>Mueller Co</Nm>");
    const where = db.mandate.mock.calls[0][0].include.person.include.renters.include.lease.include.charges.where;
    expect(where.dueDate.lte).toBeInstanceOf(Date);
  });
});
