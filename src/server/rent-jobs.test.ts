import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const chargeMonth = vi.fn(async () => 3);
vi.mock("@/lib/api-ops", () => ({ chargeMonth }));
const notifyByEmail = vi.fn(async () => {});
vi.mock("@/lib/notify", () => ({ notifyByEmail }));
vi.mock("@/lib/tenant-currency", () => ({ getTenantCurrency: async () => "EUR" }));

const tenantState = { autoChargesMonth: null as string | null };
const prisma = {
  tenant: {
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      "notifyEmail" in where ? [{ id: "t1" }] : tenantState.autoChargesMonth === "2026-12" ? [] : [{ id: "t1" }]),
    updateMany: vi.fn(async ({ data }: { data: { autoChargesMonth: string } }) => {
      if (tenantState.autoChargesMonth === data.autoChargesMonth) return { count: 0 };
      tenantState.autoChargesMonth = data.autoChargesMonth;
      return { count: 1 };
    }),
  },
  rentAdjustment: {
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      "notifiedAt" in where
        ? [{
            id: "a1", tenantId: "t1", effectiveDate: new Date("2026-12-15"), newRentCold: 550,
            lease: {
              endDate: null, components: [{ type: "NEBENKOSTEN", amount: 150, effectiveDate: null, endDate: null }],
              unit: { label: "WE 1", building: { property: { name: "Haus A" } } },
              renters: [{ person: { email: "m@x.de", mandates: [] } }],
            },
          }]
        : []),
    update: vi.fn(async () => ({})),
  },
  auditLog: { create: vi.fn(async () => ({})) },
  $transaction: vi.fn(async () => []),
  lease: { update: vi.fn() },
};
vi.mock("@/lib/prisma", () => ({ prisma }));
const { runRentJobs, rentChangeMail } = await import("./rent-jobs");

beforeEach(() => vi.clearAllMocks());

describe("Miet-Automatik (#150, #151)", () => {
  it("kündigt die Staffel mit neuem Gesamtbetrag an und merkt sich das", async () => {
    await runRentJobs(new Date("2026-12-08T10:00:00Z"));
    expect(notifyByEmail).toHaveBeenCalledTimes(1);
    const [, kind, to, mail] = notifyByEmail.mock.calls[0] as unknown as [string, string, string[], { title: string; body: string }];
    expect(kind).toBe("RENT_CHANGED");
    expect(to).toEqual(["m@x.de"]);
    expect(mail.body).toMatch(/550,00/);
    expect(mail.body).toMatch(/700,00/);
    expect(mail.body).toMatch(/Dauerauftrag/);
    expect(prisma.rentAdjustment.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a1" } }));
  });

  it("Sollstellungen nur einmal je Monat", async () => {
    tenantState.autoChargesMonth = "2026-11";
    await runRentJobs(new Date("2026-12-01T06:00:00Z"));
    await runRentJobs(new Date("2026-12-01T06:05:00Z"));
    expect(chargeMonth).toHaveBeenCalledTimes(1);
    expect(chargeMonth).toHaveBeenCalledWith("t1", 2026, 12);
  });

  it("Lastschrift: Hinweis statt Dauerauftrag", () => {
    expect(rentChangeMail({ date: "01.01.2027", unit: "WE 1", property: "Haus A", rentCold: "550 €", total: "700 €", debit: true }).body).toMatch(/Lastschrift/);
  });
});
